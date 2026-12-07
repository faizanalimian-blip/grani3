// Blog Post page: property search box (LTR + RTL)
// Same behaviour as the Home page hero search: pick filters, click Search,
// land on /properties with the filters applied.
//
// Page structure (box151):
//   #filterLTR  -> #countryDropdown, #cityDropdown, #propertyTypeDropdown,
//                  #bedroomsDropdown, #priceDropdown, #searchButton
//   #filterRTL  -> same IDs with an RTL suffix
// Hebrew: #filterRTL expands, #filterLTR collapses. English / German: the reverse.
// Header and footer switching is already handled in masterPage.js.

import wixLocation from 'wix-location';
import wixWindowFrontend from 'wix-window-frontend';
import { getAllCountries, getAllCitiesByCountry, getAllPropertyTypes } from 'backend/search.web';

// Labels for the "Any" options and the static Bedrooms / Price options.
// Values stay the same in every language; only labels change.
const LABELS = {
    en: {
        anyCountry: 'Any Country', anyCity: 'Any City', anyType: 'Any Type',
        anyBedrooms: 'Any Bedrooms', bed1: '1 Bedroom', bedN: (n) => `${n} Bedrooms`, bed5: '5+ Bedrooms',
        anyPrice: 'Any Price', upTo250: 'Up to €250K'
    },
    de: {
        anyCountry: 'Alle Länder', anyCity: 'Alle Städte', anyType: 'Alle Typen',
        anyBedrooms: 'Beliebig', bed1: '1 Schlafzimmer', bedN: (n) => `${n} Schlafzimmer`, bed5: '5+ Schlafzimmer',
        anyPrice: 'Beliebiger Preis', upTo250: 'Bis €250K'
    },
    he: {
        anyCountry: 'כל המדינות', anyCity: 'כל הערים', anyType: 'כל הסוגים',
        anyBedrooms: 'כל מספר חדרים', bed1: 'חדר שינה 1', bedN: (n) => `${n} חדרי שינה`, bed5: '5+ חדרי שינה',
        anyPrice: 'כל מחיר', upTo250: 'עד €250K'
    }
};

// $w() needs literal selectors, so each box is written out in full.
const getLtrBox = () => ({
    container: $w('#filterLTR'),
    country: $w('#countryDropdown'),
    city: $w('#cityDropdown'),
    type: $w('#propertyTypeDropdown'),
    bedrooms: $w('#bedroomsDropdown'),
    price: $w('#priceDropdown'),
    search: $w('#searchButton')
});

const getRtlBox = () => ({
    container: $w('#filterRTL'),
    country: $w('#countryDropdownRTL'),
    city: $w('#cityDropdownRTL'),
    type: $w('#propertyTypeDropdownRTL'),
    bedrooms: $w('#bedroomsDropdownRTL'),
    price: $w('#priceDropdownRTL'),
    search: $w('#searchButtonRTL')
});

let lang = 'en';
let t = LABELS.en;
let cityRequestId = 0; // guards against a slow city response overwriting a newer one

$w.onReady(async function () {
    lang = wixWindowFrontend.multilingual.currentLanguage || 'en';
    t = LABELS[lang] || LABELS.en;

    const isRTL = lang === 'he';
    const active = isRTL ? getRtlBox() : getLtrBox();
    const inactive = isRTL ? getLtrBox() : getRtlBox();

    // Switch boxes first, before any awaits, so the right box is in the
    // server-rendered page and the wrong one never flashes on screen.
    inactive.container.collapse();
    active.container.expand();

    // Only the visible box gets handlers and options; the collapsed one is never used.
    active.country.onChange(() => loadCities(active, active.country.value));
    active.search.onClick(() => goToListings(active));

    setStaticOptions(active);

    active.city.options = [{ label: t.anyCity, value: '' }];
    active.city.disable();

    const [countries, types] = await Promise.all([
        safeCall(() => getAllCountries(lang)),
        safeCall(() => getAllPropertyTypes(lang))
    ]);

    active.country.options = withAny(toOptions(countries), t.anyCountry);
    active.type.options = withAny(toOptions(types), t.anyType);
});

// Bedrooms and Price use the same values the Home page sends
function setStaticOptions(box) {
    box.bedrooms.options = [
        { label: t.anyBedrooms, value: '' },
        { label: t.bed1, value: '1' },
        { label: t.bedN(2), value: '2' },
        { label: t.bedN(3), value: '3' },
        { label: t.bedN(4), value: '4' },
        { label: t.bed5, value: '5' }
    ];

    // Value format is "min-max"; 0 means no limit on that side
    box.price.options = [
        { label: t.anyPrice, value: '' },
        { label: t.upTo250, value: '0-250000' },
        { label: '€250K – €500K', value: '250000-500000' },
        { label: '€500K – €1M', value: '500000-1000000' },
        { label: '€1M – €2M', value: '1000000-2000000' },
        { label: '€2M+', value: '2000000-0' }
    ];
}

async function loadCities(box, country) {
    const requestId = ++cityRequestId;

    box.city.options = [{ label: t.anyCity, value: '' }];
    box.city.value = '';
    box.city.disable();

    if (!country) return;

    const cities = await safeCall(() => getAllCitiesByCountry(country, lang));
    if (requestId !== cityRequestId) return; // user picked another country meanwhile

    box.city.options = withAny(toOptions(cities), t.anyCity);
    box.city.value = '';
    box.city.enable();
}

function goToListings(box) {
    const params = [];
    const add = (key, value) => {
        if (value) params.push(`${key}=${encodeURIComponent(value)}`);
    };

    add('country', box.country.value);
    add('city', box.city.value);
    add('propertyType', box.type.value);
    add('bedrooms', box.bedrooms.value);

    const [min, max] = String(box.price.value || '').split('-').map(Number);
    if (min > 0) add('minPrice', String(min));
    if (max > 0) add('maxPrice', String(max));

    // Relative path: Wix Multilingual keeps the visitor on /de/ or /he/ by itself.
    // Adding the language prefix manually is what produces broken URLs like /de/he.
    wixLocation.to(params.length ? `/properties?${params.join('&')}` : '/properties');
}

// Accepts an array of strings, an array of { label, value }, or an object wrapping the array
function toOptions(result) {
    const list = Array.isArray(result)
        ? result
        : (result && (result.items || result.cities || result.data || result.options)) || [];

    return list
        .filter(Boolean)
        .map((item) => (typeof item === 'string'
            ? { label: item, value: item }
            : { label: String(item.label ?? item.value), value: String(item.value ?? item.label) }))
        .filter((option) => option.value);
}

function withAny(options, anyLabel) {
    return [{ label: anyLabel, value: '' }, ...options];
}

async function safeCall(fn) {
    try {
        return await fn();
    } catch (err) {
        console.error('Search box options failed to load', err);
        return [];
    }
}