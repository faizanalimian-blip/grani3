// =====================================================================
// Sharon Homes · City page (dh4jr) · page code
// ---------------------------------------------------------------------
// What this does
//  1. Shows the English layout (LTR sections) for en/de and the Hebrew
//     layout (RTL sections) for he. The other set is collapsed.
//  2. Loads the current location from the "Locations" CMS collection and
//     writes every text into BOTH layouts. Wix Multilingual returns the
//     fields in the visitor's language, so English, German and Hebrew all
//     come from the same item.
//  3. Live data from "Properties": hero stats, featured listings, the
//     "See all {total}" button, and {total}/{apartments}/{villas} tokens
//     in the highlights and FAQ answers.
//  4. FAQs from "LocationFaqs" (filtered to this location) + FAQPage
//     structured data.
//  5. Filter box sends visitors to /properties with the filters applied.
//
// Before converting to a dynamic page the code falls back to the
// PREVIEW_SLUG item, so you can test it on the static page right now.
// =====================================================================

import wixData from 'wix-data';
import wixWindowFrontend from 'wix-window-frontend';
import wixLocationFrontend from 'wix-location-frontend';
import wixSeoFrontend from 'wix-seo-frontend';
import { getAllCountries, getAllCitiesByCountry, getAllPropertyTypes } from 'backend/search.web';

// ---------- settings ----------
const PREVIEW_SLUG = 'paphos';                 // used while the page is still static
const LIVE_STATUSES = ['Approved', 'Available']; // same set the /properties page shows
const LISTINGS_LIMIT = 6;
const LISTINGS_PATH = '/properties';
const DETAILS_PATH = '/property-details/';
// Turn on only if links from /he or /de open the English page.
const ADD_LANG_PREFIX = false;

const TYPE_GROUPS = {
    apartments: ['Apartment', 'Penthouse', 'Studio', 'Duplex', 'Maisonette'],
    villas: ['Villa'],
    houses: ['Detached house', 'Semi-detached', 'Townhouse', 'Bungalow']
};

// Small UI dictionary for things that are not CMS content
const UI = {
    en: { bed: 'bed', bath: 'bath', any: 'Any', anyArea: 'Any neighbourhood', anyType: 'Any type', anyPrice: 'Any price', anyCity: 'Any city', anyCountry: 'Any country' },
    de: { bed: 'Schlafz.', bath: 'Bäder', any: 'Beliebig', anyArea: 'Alle Viertel', anyType: 'Alle Typen', anyPrice: 'Beliebiger Preis', anyCity: 'Alle Städte', anyCountry: 'Alle Länder' },
    he: { bed: 'חדרי שינה', bath: 'חדרי רחצה', any: 'הכל', anyArea: 'כל השכונות', anyType: 'כל הסוגים', anyPrice: 'כל מחיר', anyCity: 'כל הערים', anyCountry: 'כל המדינות' }
};
const TYPE_LABELS = {
    de: { 'Apartment': 'Apartment', 'Villa': 'Villa', 'Detached house': 'Einfamilienhaus', 'Semi-detached': 'Doppelhaus', 'Townhouse': 'Reihenhaus', 'Bungalow': 'Bungalow', 'Penthouse': 'Penthouse', 'Maisonette': 'Maisonette', 'Studio': 'Studio', 'Duplex': 'Duplex' },
    he: { 'Apartment': 'דירה', 'Villa': 'וילה', 'Detached house': 'בית פרטי', 'Semi-detached': 'דו־משפחתי', 'Townhouse': 'בית טורי', 'Bungalow': 'בונגלו', 'Penthouse': 'פנטהאוז', 'Maisonette': 'דופלקס', 'Studio': 'סטודיו', 'Duplex': 'דופלקס' }
};

// ---------- element maps ($w selectors stay as string literals) ----------
const getLtr = () => ({
    sections: [$w('#LTR1'), $w('#section31'), $w('#section34'), $w('#LTR4'), $w('#section38'), $w('#section39')],
    heroSection: $w('#LTR1'),
    heroEyebrow: $w('#text10'), heroTitle: $w('#text9'), heroSubtitle: $w('#text11'),
    stats: $w('#repeater1'), statNumId: '#text176', statLabelId: '#text177',
    heroViewAll: $w('#button14'),
    filter: {
        country: null,
        city: $w('#cityDropdown'),
        neighbourhood: $w('#neighbourhoodDropdown'),
        type: $w('#propertyTypeDropdown'),
        bedrooms: $w('#bedroomsDropdown'),
        price: $w('#priceDropdown'),
        search: $w('#searchButton')
    },
    introEyebrow: $w('#text233'), introRich: $w('#richContentViewer1'),
    glanceTitle: $w('#text234'), highlights: $w('#text235'),
    tabs: $w('#selectionTags1'),
    listingsEyebrow: $w('#text239'), listingsTitle: $w('#text240'),
    listings: $w('#repeatorLTR'),
    card: { image: '#image1', details: '#detailButton', price: '#priceText', beds: '#text241', baths: '#bedroomsText', size: '#text242', title: '#titleText', location: '#cityText', type: '#propertyTypeText' },
    seeAll: $w('#button19'),
    faqSection: $w('#section38'), faqTitle: $w('#text261'), faqs: $w('#repeater15'), faqQId: '#text262', faqAId: '#text263',
    ctaEyebrow: $w('#text265'), ctaTitle: $w('#text264'), ctaText: $w('#text68')
});

const getRtl = () => ({
    sections: [$w('#section32'), $w('#section33'), $w('#section35'), $w('#section36'), $w('#section40'), $w('#RTL4')],
    heroSection: $w('#section32'),
    heroEyebrow: $w('#text232'), heroTitle: $w('#text231'), heroSubtitle: $w('#text230'),
    stats: $w('#repeater2'), statNumId: '#text229', statLabelId: '#text228',
    heroViewAll: $w('#button16'),
    filter: {
        country: $w('#dropdown1'),
        city: $w('#dropdown2'),
        neighbourhood: null,
        type: $w('#dropdown5'),
        bedrooms: $w('#dropdown4'),
        price: $w('#dropdown3'),
        search: $w('#button17')
    },
    introEyebrow: $w('#text236'), introRich: $w('#richContentViewer2'),
    glanceTitle: $w('#text238'), highlights: $w('#text237'),
    tabs: $w('#selectionTags2'),
    listingsEyebrow: $w('#text251'), listingsTitle: $w('#text250'),
    listings: $w('#repeater3'),
    card: { image: '#imageX2', details: '#button18', price: '#text243', beds: '#text246', baths: '#text245', size: '#text244', title: '#text247', location: '#text248', type: '#text249' },
    seeAll: $w('#button27'),
    faqSection: $w('#section40'), faqTitle: $w('#text268'), faqs: $w('#repeater16'), faqQId: '#text267', faqAId: '#text266',
    ctaEyebrow: $w('#text215'), ctaTitle: $w('#text214'), ctaText: $w('#text213')
});

// ---------- page ----------
let lang = 'en';
let ui = UI.en;
let loc = null;          // current Locations item
let counts = {};         // live numbers
let view = null;         // active element map

$w.onReady(async function () {
    lang = (wixWindowFrontend.multilingual && wixWindowFrontend.multilingual.currentLanguage) || 'en';
    ui = UI[lang] || UI.en;
    const isRtl = lang === 'he';

    // 1. Show the right layout first, before any await, so nothing flashes
    const ltr = getLtr();
    const rtl = getRtl();
    view = isRtl ? rtl : ltr;
    const hidden = isRtl ? ltr : rtl;
    hidden.sections.forEach((s) => safe(() => s.collapse()));
    view.sections.forEach((s) => safe(() => s.expand()));

    // 2. Location item
    loc = await getLocation();
    if (!loc) {
        console.warn('[City] No Locations item found for this URL');
        return;
    }

    // 3. Live numbers, then everything that depends on them
    counts = await getCounts();
    fillStaticTexts();
    fillStats();
    setupLinks();

    await Promise.all([
        loadListings('all'),
        loadFaqs(),
        setupFilter()
    ]);
    setupTabs();
    applySeo();
});

// ---------- data ----------
async function getLocation() {
    // a) dynamic page: item from the page's dataset
    try {
        const ds = $w('#dynamicDataset');
        if (ds && typeof ds.onReadyAsync === 'function') {
            await ds.onReadyAsync();
            const item = ds.getCurrentItem();
            if (item && item.slug) return item;
        }
    } catch (e) { /* not a dynamic page yet */ }

    // b) slug from the URL, then the preview item
    const path = wixLocationFrontend.path || [];
    const slugs = [path[path.length - 1], PREVIEW_SLUG].filter(Boolean);
    for (const slug of slugs) {
        const res = await wixData.query('Locations').eq('slug', String(slug).toLowerCase()).limit(1).find();
        if (res.items.length) return res.items[0];
    }
    return null;
}

function baseQuery() {
    let q = wixData.query('Properties')
        .eq(loc.filterField || 'stateCity', loc.filterValue)
        .hasSome('status', LIVE_STATUSES);
    if (loc.propertyType) q = q.hasSome('propertyType', [loc.propertyType]);
    return q;
}

async function getCounts() {
    const out = { total: 0, apartments: 0, villas: 0, areas: 0 };
    try {
        const [total, apartments, villas, areas] = await Promise.all([
            baseQuery().count(),
            baseQuery().hasSome('propertyType', ['Apartment']).count(),
            baseQuery().hasSome('propertyType', TYPE_GROUPS.villas).count(),
            baseQuery().limit(1000).distinct('neighbourhood')
        ]);
        out.total = total;
        out.apartments = apartments;
        out.villas = villas;
        out.areas = areas.items.filter((n) => n && n !== loc.filterValue).length;
        out.areaList = areas.items.filter((n) => n && n !== loc.filterValue).sort();
    } catch (e) {
        console.error('[City] counts failed', e);
    }
    return out;
}

// ---------- texts ----------
function fillStaticTexts() {
    setText(view.heroEyebrow, loc.heroEyebrow);
    setText(view.heroTitle, loc.heroTitle);
    setText(view.heroSubtitle, loc.heroSubtitle);
    if (loc.heroImage) safe(() => { view.heroSection.background.src = loc.heroImage; });

    setText(view.introEyebrow, loc.introEyebrow);
    if (loc.introText) safe(() => { view.introRich.content = loc.introText; });
    setText(view.glanceTitle, loc.glanceTitle);
    setLines(view.highlights, tokens(loc.highlights));

    setText(view.listingsEyebrow, loc.listingsEyebrow);
    setText(view.listingsTitle, loc.listingsTitle);

    setText(view.faqTitle, loc.faqTitle);

    setText(view.ctaEyebrow, loc.ctaEyebrow);
    setText(view.ctaTitle, loc.ctaTitle);
    setText(view.ctaText, loc.ctaText);
}

function fillStats() {
    const rows = [
        { _id: 's1', num: counts.total, label: loc.stat1Label },
        { _id: 's2', num: counts.apartments, label: loc.stat2Label },
        { _id: 's3', num: counts.villas, label: loc.stat3Label },
        { _id: 's4', num: counts.areas, label: loc.stat4Label }
    ].filter((r) => r.label);
    if (!rows.length) return;
    const numId = view.statNumId;
    const labelId = view.statLabelId;
    view.stats.onItemReady(($item, data) => {
        setText($item(numId), formatNumber(data.num));
        setText($item(labelId), data.label);
    });
    view.stats.data = rows;
}

function setupLinks() {
    const url = listingsUrl({ country: loc.country, city: loc.filterValue });
    safe(() => {
        if (loc.heroButtonLabel) view.heroViewAll.label = loc.heroButtonLabel;
        view.heroViewAll.link = url;
    });
    safe(() => {
        if (loc.seeAllLabel) view.seeAll.label = tokens(loc.seeAllLabel);
        view.seeAll.link = url;
    });
}

// ---------- listings ----------
async function loadListings(group) {
    let q = baseQuery();
    if (group && TYPE_GROUPS[group]) q = q.hasSome('propertyType', TYPE_GROUPS[group]);
    let items = [];
    try {
        const res = await q.descending('featured').descending('_updatedDate').limit(LISTINGS_LIMIT).find();
        items = res.items;
    } catch (e) {
        console.error('[City] listings failed', e);
    }
    const c = view.card;
    view.listings.onItemReady(($item, p) => {
        const img = Array.isArray(p.gallery) && p.gallery.length ? p.gallery[0].src : null;
        if (img) safe(() => { $item(c.image).src = img; });
        setText($item(c.price), priceText(p));
        setText($item(c.beds), p.minBedrooms ? `${p.minBedrooms} ${ui.bed}` : (p.noOfBedrooms || ''));
        setText($item(c.baths), p.bathrooms ? `${p.bathrooms} ${ui.bath}` : '');
        setText($item(c.size), p.sizeSqm ? `${Math.round(p.sizeSqm)} m²` : '');
        setText($item(c.title), p.title);
        setText($item(c.location), [p.neighbourhood, p.location || p.stateCity].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '));
        const t = Array.isArray(p.propertyType) ? p.propertyType[0] : p.propertyType;
        setText($item(c.type), typeLabel(t));
        safe(() => { $item(c.details).link = withLang(DETAILS_PATH + p._id); });
        safe(() => { $item(c.image).link = withLang(DETAILS_PATH + p._id); });
    });
    view.listings.data = items;
}

function setupTabs() {
    const tags = view.tabs;
    safe(() => {
        tags.onChange(() => {
            const vals = tags.value || [];
            const last = vals[vals.length - 1];
            tags.value = last ? [last] : [];            // behave like single-select
            const opt = (tags.options || []).find((o) => o.value === last) || { value: last || '', label: '' };
            loadListings(groupFromTag(`${opt.value} ${opt.label}`));
        });
    });
}

function groupFromTag(text) {
    const t = String(text || '').toLowerCase();
    if (/apart|wohnung|דיר/.test(t)) return 'apartments';
    if (/villa|villen|ויל/.test(t)) return 'villas';
    if (/house|haus|häus|בית|בתים/.test(t)) return 'houses';
    return 'all';
}

// ---------- FAQ ----------
async function loadFaqs() {
    let faqs = [];
    try {
        const res = await wixData.query('LocationFaqs').eq('location', loc._id).ascending('sortOrder').find();
        faqs = res.items.map((f) => ({ _id: f._id, q: f.title, a: tokens(f.answer) }));
    } catch (e) {
        console.error('[City] faqs failed', e);
    }
    if (!faqs.length) {
        safe(() => view.faqSection.collapse());
        return;
    }
    const qId = view.faqQId;
    const aId = view.faqAId;
    view.faqs.onItemReady(($item, f) => {
        setText($item(qId), f.q);
        setText($item(aId), f.a);
    });
    view.faqs.data = faqs;
    loc._faqs = faqs;
}

// ---------- filter box ----------
async function setupFilter() {
    const f = view.filter;
    setOptions(f.bedrooms, [
        { label: ui.any, value: '' },
        { label: '1+', value: '1' }, { label: '2+', value: '2' }, { label: '3+', value: '3' },
        { label: '4+', value: '4' }, { label: '5+', value: '5' }
    ]);
    setOptions(f.price, [
        { label: ui.anyPrice, value: '' },
        { label: '< €250K', value: '0-250000' },
        { label: '€250K – €500K', value: '250000-500000' },
        { label: '€500K – €1M', value: '500000-1000000' },
        { label: '€1M – €2M', value: '1000000-2000000' },
        { label: '€2M+', value: '2000000-0' }
    ]);

    const [countries, cities, types] = await Promise.all([
        f.country ? call(getAllCountries, lang) : Promise.resolve([]),
        call(getAllCitiesByCountry, loc.country, lang),
        call(getAllPropertyTypes, lang)
    ]);

    if (f.country) {
        setOptions(f.country, [{ label: ui.anyCountry, value: '' }, ...toOptions(countries)]);
        safe(() => { f.country.value = loc.country; });
        safe(() => f.country.onChange(async () => {
            const list = await call(getAllCitiesByCountry, f.country.value, lang);
            setOptions(f.city, [{ label: ui.anyCity, value: '' }, ...toOptions(list)]);
        }));
    }
    setOptions(f.city, [{ label: ui.anyCity, value: '' }, ...toOptions(cities)]);
    safe(() => { f.city.value = loc.filterValue; });

    setOptions(f.type, [{ label: ui.anyType, value: '' }, ...toOptions(types)]);
    if (loc.propertyType) safe(() => { f.type.value = loc.propertyType; });

    if (f.neighbourhood) {
        const areas = (counts.areaList || []).map((n) => ({ label: n, value: n }));
        setOptions(f.neighbourhood, [{ label: ui.anyArea, value: '' }, ...areas]);
        safe(() => f.city.onChange(() => {
            // neighbourhood list only applies to this page's city
            const same = f.city.value === loc.filterValue;
            setOptions(f.neighbourhood, [{ label: ui.anyArea, value: '' }, ...(same ? areas : [])]);
        }));
    }

    safe(() => f.search.onClick(() => {
        const [minPrice, maxPrice] = String(val(f.price) || '').split('-');
        wixLocationFrontend.to(listingsUrl({
            country: f.country ? val(f.country) : loc.country,
            city: val(f.city),
            neighbourhood: f.neighbourhood ? val(f.neighbourhood) : '',
            propertyType: val(f.type),
            bedrooms: val(f.bedrooms),
            minPrice: minPrice && minPrice !== '0' ? minPrice : '',
            maxPrice: maxPrice && maxPrice !== '0' ? maxPrice : ''
        }));
    }));
}

// ---------- SEO ----------
function applySeo() {
    // FAQPage structured data (kept alongside any existing items)
    safe(() => {
        if (!loc._faqs || !loc._faqs.length) return;
        const faqLd = {
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: loc._faqs.map((f) => ({
                '@type': 'Question',
                name: f.q,
                acceptedAnswer: { '@type': 'Answer', text: f.a }
            }))
        };
        const existing = (wixSeoFrontend.structuredData || []).filter((d) => d && d['@type'] !== 'FAQPage');
        quiet(wixSeoFrontend.setStructuredData([...existing, faqLd]));
    });
    // Keep unfinished locations out of Google
    safe(() => {
        if (loc.indexable !== false) return;
        const tags = (wixSeoFrontend.metaTags || []).filter((t) => t.name !== 'robots');
        quiet(wixSeoFrontend.setMetaTags([...tags, { name: 'robots', content: 'noindex' }]));
    });
}

function quiet(p) {
    if (p && typeof p.catch === 'function') p.catch((e) => console.warn('[City] SEO', e && e.message));
}

// ---------- helpers ----------
function tokens(text) {
    if (!text) return text;
    return String(text)
        .replace(/\{total\}/g, formatNumber(counts.total))
        .replace(/\{apartments\}/g, formatNumber(counts.apartments))
        .replace(/\{villas\}/g, formatNumber(counts.villas))
        .replace(/\{areas\}/g, formatNumber(counts.areas));
}

function formatNumber(n) {
    const locale = lang === 'de' ? 'de-DE' : 'en-GB';
    return Number(n || 0).toLocaleString(locale);
}

function priceText(p) {
    const locale = lang === 'de' ? 'de-DE' : 'en-GB';
    const fmt = (n) => Number(n).toLocaleString(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
    if (p.minPrice && p.maxPrice && p.maxPrice > p.minPrice) return `${fmt(p.minPrice)} – ${fmt(p.maxPrice)}`;
    if (p.minPrice) return fmt(p.minPrice);
    return p.price || '';
}

function typeLabel(t) {
    if (!t) return '';
    const map = TYPE_LABELS[lang];
    return (map && map[t]) || t;
}

function withLang(path) {
    if (!ADD_LANG_PREFIX || lang === 'en') return path;
    return `/${lang}${path}`;
}

function listingsUrl(params) {
    const qs = Object.keys(params)
        .filter((k) => params[k])
        .map((k) => `${k}=${encodeURIComponent(params[k])}`)
        .join('&');
    return withLang(qs ? `${LISTINGS_PATH}?${qs}` : LISTINGS_PATH);
}

function setText(el, value) {
    if (!el || value === undefined || value === null || value === '') return;
    safe(() => { el.text = String(value); });
}

// One line per point; "Label: text" gets a bold label. Keeps the
// element's own paragraph class and inline style from the design.
function setLines(el, text) {
    if (!el || !text) return;
    safe(() => {
        const html = el.html || '';
        const block = html.match(/<(p|h[1-6])(\s[^>]*)?>/i);
        const tag = block ? block[1] : 'p';
        const attrs = block && block[2] ? block[2] : '';
        const span = html.match(/<span[^>]*style="([^"]*)"[^>]*>/i);
        const open = span ? `<span style="${span[1]}">` : '<span>';
        el.html = String(text).split('\n').filter((l) => l.trim()).map((line) => {
            const i = line.indexOf(':');
            const body = i > 0
                ? `<span style="font-weight:bold">${esc(line.slice(0, i + 1))}</span>${esc(line.slice(i + 1))}`
                : esc(line);
            return `<${tag}${attrs}>${open}${body}</span></${tag}>`;
        }).join('');
    });
}

function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function setOptions(el, options) {
    if (!el) return;
    safe(() => { el.options = options; });
}

function val(el) {
    try { return el ? el.value : ''; } catch (e) { return ''; }
}

// Accepts strings, {label, value}, or {items|cities|data|options: [...]}
function toOptions(list) {
    const arr = Array.isArray(list) ? list
        : (list && (list.items || list.cities || list.data || list.options)) || [];
    return arr.map((o) => (typeof o === 'string'
        ? { label: o, value: o }
        : { label: String(o.label || o.title || o.value || ''), value: String(o.value || o.label || o.title || '') }))
        .filter((o) => o.value);
}

async function call(fn, ...args) {
    try { return await fn(...args); } catch (e) { console.error('[City] backend call failed', e); return []; }
}

function safe(fn) {
    try { return fn(); } catch (e) { console.warn('[City]', e && e.message); return undefined; }
}