import wixData from 'wix-data';
import { fetch } from 'wix-fetch';
import { Permissions, webMethod } from 'wix-web-module';
import { files } from 'wix-media.v2';
import { elevate } from 'wix-auth';

const KW7_SOURCE = 'kw7';
const PIXELBIN_API_TOKEN = "3d1ee755-e8ed-48e5-82f7-e806572da33e";
const AUTH_HEADER = `Bearer ${Buffer.from(PIXELBIN_API_TOKEN).toString('base64')}`;
const REMOVE_URL = 'https://api.pixelbin.io/service/platform/transformation/v1.0/predictions/wm/remove';
const DETECT_URL = 'https://api.pixelbin.io/service/platform/transformation/v1.0/predictions/wmc/detect';

function log(cat, msg, data = null) {
    const t = new Date().toISOString().split('T')[1].slice(0, 8);
    data ? console.log(`[${t}] [PIPE-${cat}] ${msg}:`, data) : console.log(`[${t}] [PIPE-${cat}] ${msg}`);
}

// Stable hash — same image always lands in the same batch, regardless of concurrent runs
function stableHash(str) {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash + str.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
}

function buildMultipartBody(fields, boundary) {
    let body = '';
    for (const [key, value] of Object.entries(fields)) {
        body += `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`;
    }
    body += `--${boundary}--\r\n`;
    return body;
}

async function submitJob(url, fields) {
    const boundary = '----PixelbinBoundary' + Date.now();
    const response = await fetch(url, {
        method: 'POST',
        headers: { 'Accept': 'application/json', 'Authorization': AUTH_HEADER, 'Content-Type': `multipart/form-data; boundary=${boundary}` },
        body: buildMultipartBody(fields, boundary)
    });
    if (!response.ok) throw new Error(`Submit failed: HTTP ${response.status} - ${await response.text()}`);
    return await response.json();
}

async function pollForResult(getUrl, deadline, intervalMs = 2000) {
    while (Date.now() < deadline) {
        const response = await fetch(getUrl, { method: 'GET', headers: { 'Accept': 'application/json', 'Authorization': AUTH_HEADER } });
        if (!response.ok) throw new Error(`Poll failed: HTTP ${response.status} - ${await response.text()}`);
        const data = await response.json();
        if (data.status === 'SUCCESS' || data.status === 'FAILURE') return data;
        const remaining = deadline - Date.now();
        if (remaining <= intervalMs) break;
        await new Promise(r => setTimeout(r, intervalMs));
    }
    throw new Error('Polling budget exhausted');
}

async function detectWatermark(imageUrl, deadline) {
    const submit = await submitJob(DETECT_URL, { 'input.image': imageUrl, 'input.detect_text': 'false' });
    const final = await pollForResult(submit.urls.get, deadline);
    // A failed check is an error, not "no logo".
    if (final.status !== 'SUCCESS') throw new Error(`Detection failed: ${JSON.stringify(final.error || final.status)}`);
    return final.output?.watermark === true;
}

async function removeWatermark(imageUrl, deadline, box = '0_0_100_100') {
    const submit = await submitJob(REMOVE_URL, {
        'input.image': imageUrl, 'input.mask': '', 'input.rem_text': 'true', 'input.rem_logo': 'true',
        'input.box1': box,'input.box2': '0_0_0_0', 'input.box3': '0_0_0_0', 'input.box4': '0_0_0_0', 'input.box5': '0_0_0_0'
    });
    const final = await pollForResult(submit.urls.get, deadline);
    if (final.status !== 'SUCCESS') throw new Error(`Removal failed: ${JSON.stringify(final.error || final.status)}`);
    return final.output?.[0] || null;
}

// ── Shared photo helpers ──────────────────────────────────────────────────────
const wixMediaUrl = slug => `https://static.wixstatic.com/media/${slug}`;

async function imageSize(fileId) {
    const response = /** @type {any} */ (await elevate(files.getFileDescriptor)(fileId));
    const image = (response?.file || response)?.media?.image?.image;
    const width = image?.width || Number(String(image).match(/originWidth=(\d+)/)?.[1]);
    const height = image?.height || Number(String(image).match(/originHeight=(\d+)/)?.[1]);
    if (!width || !height) throw new Error('Could not read the image size');
    return { width, height };
}

// Pixelbin refuses images over 5000px, so those are sent scaled down.
function pixelbinSource(slug, { width, height }) {
    if (Math.max(width, height) <= 5000) return { url: wixMediaUrl(slug), width, height };
    const scale = 4000 / Math.max(width, height);
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    return { url: `${wixMediaUrl(slug)}/v1/fit/w_${w},h_${h},q_90/photo.jpg`, width: w, height: h };
}

// Remove the logo and copy the clean file into Wix Media. Throws on any problem.
// Only the top-left corner is cleaned, where KW puts its logo, so text elsewhere
// (floor plans, signs) is left alone.
async function removeAndImport(img, deadline, elevatedImport) {
    // Always start from the original, so an earlier bad result is not carried over.
    const original = img.previousSlug || img.slug;
    const { url, width, height } = pixelbinSource(original, await imageSize(original));
    // The logo is sized from the photo's width, so the box height depends on the shape.
    // Values are percent of the image, starting at the top-left corner.
    const logoBox = `0_0_27_${Math.min(100, Math.ceil(16.5 * width / height))}`;

    const cleanedUrl = await removeWatermark(url, deadline, logoBox);
    if (!cleanedUrl) throw new Error('Pixelbin returned no cleaned image');

    const importResult = await elevatedImport(/** @type {any} */ ([{ url: cleanedUrl, mediaType: 'IMAGE' }]));
    const imported = importResult.results[0];
    if (!imported.itemMetadata?.success) throw new Error('Could not import the cleaned image into Wix Media');

    const newFileId = imported.item._id;
    return {
        ...img, slug: newFileId,
        src: `wix:image://v1/${newFileId}/_.jpg#originWidth=${width}&originHeight=${height}`,
        previousSlug: original, // in case we need to go back
        hasWatermark: true, isWatermarkRemoved: true
    };
}

// ── Hourly check and clean ────────────────────────────────────────────────────
const PHOTOS_AT_ONCE = 10;
const MAX_PHOTOS_PER_RUN = 30;
const MAX_TRIES = 3;
// Errors that mean the Pixelbin account has a problem, not the photo.
const ACCOUNT_ERROR = /^(Submit|Poll) failed: HTTP (401|402|403|429)\b|credit|quota|usage limit|insufficient/i;

// Pending, including photos the old job marked done without ever checking them.
const needsCheck = img => Boolean(img.slug) && Boolean(img.src?.startsWith('wix:image://'))
    && (img.isWatermarkRemoved !== true || typeof img.hasWatermark !== 'boolean')
    && (img.checkTries || 0) < MAX_TRIES;

// Every live listing, newest first, until there is enough for one run.
async function findPhotosToCheck(batchNumber, totalBatches) {
    const found = new Map();
    let page = await wixData.query('Properties')
        .eq('kwSource', KW7_SOURCE)
        .eq('galleryImported', true)
        .ne('kwStatus', 'removed_from_feed')
        .descending('_createdDate')
        .limit(100)
        .find({ suppressAuth: true, consistentRead: true });
    for (;;) {
        for (const property of page.items) {
            for (const img of property.gallery || []) {
                const key = `${property._id}:${img.slug}`;
                if (!needsCheck(img) || stableHash(key) % totalBatches !== batchNumber) continue;
                found.set(key, { id: property._id, ref: property.kwRef, img });
                if (found.size === MAX_PHOTOS_PER_RUN) return [...found.values()];
            }
        }
        if (!page.hasNext()) return [...found.values()];
        page = await page.next();
    }
}

// Check first; only a photo with a logo is cleaned.
async function checkPhoto(img, deadline, elevatedImport) {
    const { url } = pixelbinSource(img.slug, await imageSize(img.slug));
    if (!(await detectWatermark(url, deadline))) {
        return { ...img, hasWatermark: false, isWatermarkRemoved: true };
    }
    return removeAndImport(img, deadline, elevatedImport);
}

// Fresh copy, replace only this photo, write the whole record.
async function savePhoto({ id, img }, updated) {
    const fresh = await wixData.get('Properties', id, { suppressAuth: true, consistentRead: true });
    const gallery = (fresh.gallery || []).map(g => g.slug === img.slug ? updated : g);
    await wixData.update('Properties', { ...fresh, gallery }, { suppressAuth: true });
}

// Several photos at a time. A photo is only started if there is time to finish it,
// and each result is saved as soon as it is ready (one write at a time).
async function checkPhotos(queue, startBefore, deadline, elevatedImport) {
    const tally = { checked: 0, removed: 0, failed: 0, accountError: '' };
    let next = 0;
    let saving = Promise.resolve();
    const save = (job, updated) => {
        saving = saving.then(() => savePhoto(job, updated))
            .catch(err => log('SAVE_ERR', `${job.ref}: ${err.message}`));
    };
    const worker = async () => {
        while (!tally.accountError && next < queue.length && Date.now() < startBefore) {
            const job = queue[next++];
            try {
                const updated = await checkPhoto(job.img, deadline, elevatedImport);
                tally.checked++;
                if (updated.hasWatermark) tally.removed++;
                save(job, updated);
            } catch (err) {
                log('PHASE2_ERR', `${job.ref} [${job.img.slug}]: ${err.message}`);
                if (ACCOUNT_ERROR.test(err.message)) {
                    tally.accountError = err.message; // stop, and leave the photo as it was
                    return;
                }
                tally.failed++;
                // Never marked done on failure; left alone after MAX_TRIES.
                save(job, {
                    ...job.img, isWatermarkRemoved: false,
                    checkTries: (job.img.checkTries || 0) + 1, lastError: err.message
                });
            }
        }
    };
    await Promise.all(Array.from({ length: PHOTOS_AT_ONCE }, worker));
    await saving;
    return tally;
}

export const processKw7PipelineCron = webMethod(
    Permissions.Admin, // only limits calls from pages; the schedule still runs it
    async (batchNumber, totalBatches) => {
        // Normalize inputs — Wix's cron scheduler and manual calls can both pass
        // explicit `undefined`/`null`, which overrides default parameter values entirely.
        batchNumber = Number.isInteger(batchNumber) ? batchNumber : 0;
        totalBatches = Number.isInteger(totalBatches) && totalBatches > 0 ? totalBatches : 1;

        const startedAt = new Date();
        const HARD_DEADLINE = Date.now() + 40 * 1000;
        const elevatedImport = elevate(files.bulkImportFile);
        let processedCount = 0;
        let mode = null;
        let status = 'success';
        let errorMessage = '';
        let details = '';

        try {
            // ── PHASE 1: FAST — format-fix raw properties, owned by property hash ──
            // Pure Wix-to-Wix file import, no Pixelbin involved — clears many properties per run.
            const tried = new Set(); // one failing listing must not use up the whole run
            while (Date.now() < HARD_DEADLINE - 25000) {
                const rawPage = await wixData.query('Properties')
                    .eq('kwSource', KW7_SOURCE)
                    .ne('galleryImported', true)
                    .limit(200)
                    .find({ suppressAuth: true });

                if (rawPage.items.length === 0) break;

                const target = rawPage.items.find(p => !tried.has(p._id) && stableHash(p._id) % totalBatches === batchNumber);
                if (!target) break; // nothing left owned by this batch
                tried.add(target._id);

                mode = `fast-format (batch ${batchNumber}/${totalBatches})`;

                const importRequests = (target.gallery || [])
                    .map(item => item.originalKwUrl || item.src)
                    .filter(url => url && url.startsWith('https://'))
                    .map(url => ({ url, mediaType: 'IMAGE' }));

                if (importRequests.length === 0) {
                    await wixData.update('Properties', {
                        ...target, galleryImported: true, galleryFormatFixed: true, galleryDimensionsFixed: true
                    }, { suppressAuth: true });
                    processedCount++;
                    continue;
                }

                try {
                    const result = await elevatedImport(/** @type {any} */ (importRequests));

                    const newGallery = result.results.map((res, i) => {
                        if (!res.itemMetadata?.success) return target.gallery[i]; // keep raw, retry next run
                        const file = res.item;
                        const newFileId = file._id;
                        return {
                            type: 'image', slug: newFileId,
                            src: `wix:image://v1/${newFileId}/_.jpg#originWidth=1920&originHeight=1080`,
                            title: '', alt: '', description: '',
                            originalKwUrl: target.gallery[i]?.originalKwUrl || target.gallery[i]?.src,
                            settings: { focalPoint: [0.5, 0.5], width: 1920, height: 1080 },
                            hasWatermark: null,          // not yet checked
                            isWatermarkRemoved: false    // pending — Phase 2 will catch this
                        };
                    });

                    // Only mark fully done if EVERY image actually got a real slug —
                    // otherwise this property incorrectly disappears from Phase 1's queue
                    // while still containing unformatted images.
                    const allFormatted = newGallery.every(img => img.slug && img.src?.startsWith('wix:image://'));

                    await wixData.update('Properties', {
                        ...target, gallery: newGallery,
                        galleryImported: allFormatted,
                        galleryFormatFixed: allFormatted,
                        galleryDimensionsFixed: allFormatted
                    }, { suppressAuth: true });

                    processedCount++;
                    log('PHASE1_DONE', `batch ${batchNumber}: ${target.kwRef} — ${newGallery.length} images, allFormatted: ${allFormatted}`);

                } catch (err) {
                    log('PHASE1_ERR', `${target.kwRef}: ${err.message}`);
                    break; // stop phase 1, retry this property next run
                }
            }

            // ── PHASE 2: check each photo, clean only where a logo is found ──
            const queue = await findPhotosToCheck(batchNumber, totalBatches);
            if (queue.length === 0) {
                log('IDLE', `batch ${batchNumber}: nothing owned pending`);
            } else {
                mode = `watermark-clean (batch ${batchNumber}/${totalBatches})`;
                const tally = await checkPhotos(queue, HARD_DEADLINE - 22000, HARD_DEADLINE - 4000, elevatedImport);
                processedCount += tally.checked;
                details = `checked ${tally.checked}: ${tally.removed} logos removed, ${tally.checked - tally.removed} had none, ${tally.failed} failed`;
                if (tally.accountError) {
                    status = 'error';
                    errorMessage = `Stopped: ${tally.accountError}`;
                }
            }
        } catch (err) {
            status = 'error';
            errorMessage = err.message;
        }

        try {
            await wixData.insert('CronRunLogs', {
                jobName: 'processKw7PipelineCron', trigger: `batch ${batchNumber}/${totalBatches}`,
                startedAt, finishedAt: new Date(), status, processedCount, mode: mode || 'idle',
                summaryText: `Processed ${processedCount} items in mode: ${mode || 'idle'}. ${details}`, errorMessage
            }, { suppressAuth: true });
        } catch (logErr) {
            log('LOG_WRITE_FAIL', logErr.message);
        }

        log('DONE', `batch ${batchNumber}/${totalBatches} — processed ${processedCount} items, mode: ${mode || 'idle'}. ${details} ${errorMessage}`);
        return { success: status === 'success', processedCount, mode, details, errorMessage, batchNumber, totalBatches };
    }
);

// ── Fix single photos where the logo is still there ───────────────────────────
// Skips the detector (it misses some logos) and only cleans the top-left corner,
// where KW puts its logo, so text elsewhere (floor plans, signs) is left alone.
// Run fixPhotos from the editor's test panel, 1 credit per photo. Input, one or several:
//   the address bar link copied while the photo is open full screen, or
//   <property link or ID>:<photo number>   (position on the page, starting at 1)
// With no input it does the two photos the detector missed on the client's listings.
const DEFAULT_MISSED_PHOTOS = 'febe0c84-4ae2-41b7-91f3-e1f4a36bd214:10, 7a2ed8e3-1f3b-4868-9a88-0e0e5c582a7d:9';
const PROPERTY_ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const NUMBER_TARGET = new RegExp(`(${PROPERTY_ID})\\s*[:\\s]\\s*(\\d+)(?![0-9a-f-])`, 'gi');
const OPEN_PHOTO_LINK = new RegExp(`(${PROPERTY_ID})\\?[^\\s,"]*?pgid=[^\\s,&"]*?([0-9a-f]{6}_[0-9a-f]{32})`, 'gi');
const PHOTOS_PER_RUN = 10; // processed at the same time, so one run fits the time limit

export const fixPhotos = webMethod(
    Permissions.Admin,
    async (input) => {
        const deadline = Date.now() + 40 * 1000;
        const elevatedImport = elevate(files.bulkImportFile);
        const readFresh = id => wixData.get('Properties', id, { suppressAuth: true, consistentRead: true });

        const text = String(input ?? '').trim() || DEFAULT_MISSED_PHOTOS;
        const asked = [
            ...[...text.matchAll(NUMBER_TARGET)].map(m => ({ id: m[1].toLowerCase(), photo: Number(m[2]) })),
            ...[...text.matchAll(OPEN_PHOTO_LINK)].map(m => ({ id: m[1].toLowerCase(), file: m[2].toLowerCase() }))
        ];
        if (asked.length === 0) return { error: 'Input not understood. Paste the link of the open photo, or property ID : photo number' };

        const found = new Map(); // keyed so the same photo is never paid for twice
        for (const { id, photo, file } of asked) {
            const property = await readFresh(id);
            const gallery = property?.gallery || [];
            const number = file
                ? gallery.findIndex(g => g.slug?.startsWith(file) || g.previousSlug?.startsWith(file)) + 1
                : photo;
            const img = gallery[number - 1];
            const skip = !property ? 'listing not found'
                : !img?.slug ? (file ? 'that photo is not on this listing' : 'no photo with that number')
                : img.forcedRemoval ? 'already done' : null;
            found.set(`${id}:${number || file}`, { id, photo: number, img, skip, listing: property?.kwRef || id });
        }
        const jobs = [...found.values()];

        await Promise.all(jobs.filter(job => !job.skip).slice(0, PHOTOS_PER_RUN).map(async job => {
            try {
                const cleaned = await removeAndImport(job.img, deadline, elevatedImport);
                job.updated = { ...cleaned, forcedRemoval: true }; // so the same input does not pay twice
            } catch (err) {
                job.error = err.message;
            }
        }));

        // One write per property, on a fresh copy, replacing only the photos processed here.
        const done = jobs.filter(job => job.updated);
        for (const id of new Set(done.map(job => job.id))) {
            const fresh = await readFresh(id);
            const gallery = (fresh.gallery || []).map(img =>
                done.find(job => job.id === id && job.img.slug === img.slug)?.updated || img);
            await wixData.update('Properties', { ...fresh, gallery }, { suppressAuth: true });
        }

        const failed = jobs.filter(job => job.error).length;
        const waiting = jobs.filter(job => !job.skip && !job.updated && !job.error).length;
        log('FIX_PHOTOS', `cleaned ${done.length}, failed ${failed}, waiting ${waiting}, skipped ${jobs.filter(job => job.skip).length}`);

        return {
            waiting, // if above 0, run again with the same input
            photos: jobs.map(job => ({
                listing: job.listing,
                photo: job.photo,
                result: job.skip || (job.error ? `not done: ${job.error}` : job.updated ? 'cleaned, please check' : 'not run yet'),
                after: job.updated ? wixMediaUrl(job.updated.slug) : null
            }))
        };
    }
);