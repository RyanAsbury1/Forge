// Food data: built-in basics, USDA FoodData Central, Open Food Facts, barcodes.
// All nutrient values are stored per 100 g. Units: g, except sodium/potassium/
// calcium/iron/magnesium/cholesterol/vitC in mg and vitD in µg.
import { BUILTIN_FOODS } from './builtin.js';

export const MACROS = ['kcal', 'protein', 'carbs', 'fat'];
export const NUTRIENT_KEYS = [
  'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'cholesterol',
  'sodium', 'potassium', 'calcium', 'iron', 'magnesium', 'vitC', 'vitD',
];

// Reference amounts for the micronutrient panel (US daily values / RDAs).
export const MICROS = [
  { k: 'fiber', label: 'Fiber', unit: 'g', goal: (t) => t?.fiber || 30, kind: 'min' },
  { k: 'sugar', label: 'Sugar (total)', unit: 'g', kind: 'info' },
  { k: 'satFat', label: 'Saturated fat', unit: 'g', goal: (t) => ((t?.kcal || 2200) * 0.1) / 9, kind: 'max' },
  { k: 'cholesterol', label: 'Cholesterol', unit: 'mg', goal: () => 300, kind: 'max' },
  { k: 'sodium', label: 'Sodium', unit: 'mg', goal: () => 2300, kind: 'max' },
  { k: 'potassium', label: 'Potassium', unit: 'mg', goal: (t, sex) => (sex === 'female' ? 2600 : 3400), kind: 'min' },
  { k: 'calcium', label: 'Calcium', unit: 'mg', goal: () => 1000, kind: 'min' },
  { k: 'iron', label: 'Iron', unit: 'mg', goal: (t, sex) => (sex === 'female' ? 18 : 8), kind: 'min' },
  { k: 'magnesium', label: 'Magnesium', unit: 'mg', goal: (t, sex) => (sex === 'female' ? 320 : 420), kind: 'min' },
  { k: 'vitC', label: 'Vitamin C', unit: 'mg', goal: (t, sex) => (sex === 'female' ? 75 : 90), kind: 'min' },
  { k: 'vitD', label: 'Vitamin D', unit: 'µg', goal: () => 15, kind: 'min' },
];

export function scale(per100, grams) {
  const out = {};
  for (const k of NUTRIENT_KEYS) {
    if (per100[k] != null) out[k] = (per100[k] * grams) / 100;
  }
  return out;
}

export function addNutrients(list) {
  const t = {};
  for (const n of list) {
    for (const k of NUTRIENT_KEYS) if (n[k] != null) t[k] = (t[k] || 0) + n[k];
  }
  return t;
}

const titleCase = (s) => (s && s === s.toUpperCase()
  ? s.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase())
  : s);

// ---- Built-in foods ----
export const builtinFoods = BUILTIN_FOODS.map(([name, kcal, protein, carbs, fat, fiber, sugar, satFat, sodium, servings]) => ({
  id: `local:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
  name,
  source: 'builtin',
  per100: { kcal, protein, carbs, fat, fiber, sugar, satFat, sodium },
  servings: servings.split('|').map((s) => {
    const [label, g] = s.split(':');
    return { label, g: Number(g) };
  }),
}));

function matches(text, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const t = text.toLowerCase();
  return words.every((w) => t.includes(w));
}

export function searchLocal(state, q) {
  const mine = Object.values(state.foods).filter((f) => matches(`${f.name} ${f.brand || ''}`, q));
  const recipes = Object.values(state.recipes).map(recipeToFood).filter((f) => matches(f.name, q));
  const seen = new Set(mine.map((f) => f.id));
  const built = builtinFoods.filter((f) => !seen.has(f.id) && matches(f.name, q));
  return [...recipes, ...mine, ...built].slice(0, 30);
}

// ---- USDA FoodData Central ----
const USDA_IDS = {
  1008: 'kcal', 1003: 'protein', 1004: 'fat', 1005: 'carbs', 1079: 'fiber', 2000: 'sugar',
  1063: 'sugar', 1258: 'satFat', 1253: 'cholesterol', 1093: 'sodium', 1092: 'potassium',
  1087: 'calcium', 1089: 'iron', 1090: 'magnesium', 1162: 'vitC', 1114: 'vitD',
};

function fromUsda(f) {
  const per100 = {};
  for (const n of f.foodNutrients || []) {
    const id = n.nutrientId;
    const key = USDA_IDS[id];
    if (key && per100[key] == null && n.value != null) per100[key] = n.value;
    if (!per100.kcal && (id === 2047 || id === 2048) && n.value) per100.kcal = n.value;
    if (id === 1110 && per100.vitD == null && n.value != null) per100.vitD = n.value / 40; // IU -> µg
  }
  if (per100.kcal == null) {
    const kj = (f.foodNutrients || []).find((n) => n.nutrientId === 1062)?.value;
    per100.kcal = kj ? kj / 4.184 : 4 * (per100.protein || 0) + 4 * (per100.carbs || 0) + 9 * (per100.fat || 0);
  }
  const servings = [];
  const unit = (f.servingSizeUnit || '').toLowerCase();
  if (f.servingSize && ['g', 'grm', 'ml', 'mlt'].includes(unit)) {
    const label = f.householdServingFullText ? titleCase(f.householdServingFullText) : `1 serving`;
    servings.push({ label: `${label} (${Math.round(f.servingSize)} ${unit.startsWith('m') ? 'ml' : 'g'})`, g: f.servingSize });
  }
  for (const m of f.foodMeasures || []) {
    if (m.gramWeight && m.disseminationText && !/not specified/i.test(m.disseminationText)) {
      servings.push({ label: m.disseminationText, g: m.gramWeight });
    }
  }
  return {
    id: `usda:${f.fdcId}`,
    name: titleCase(f.description),
    brand: titleCase(f.brandName || f.brandOwner || ''),
    source: 'usda',
    verified: f.dataType !== 'Branded',
    barcode: f.gtinUpc || undefined,
    per100,
    servings: servings.slice(0, 8),
  };
}

export async function searchUSDA(q, key, { branded = false } = {}) {
  const types = branded ? 'Branded' : 'Foundation,SR%20Legacy,Survey%20%28FNDDS%29';
  const url = `https://api.nal.usda.gov/fdc/v1/foods/search?api_key=${encodeURIComponent(key || 'DEMO_KEY')}`
    + `&query=${encodeURIComponent(q)}&pageSize=20&dataType=${types}`;
  const r = await fetch(url);
  if (r.status === 429) throw new Error('USDA rate limit hit. Add your free USDA API key in More → Settings.');
  if (!r.ok) throw new Error(`USDA search failed (${r.status})`);
  const d = await r.json();
  return (d.foods || []).map(fromUsda).filter((f) => f.per100.kcal != null);
}

// ---- Open Food Facts ----
const OFF_FIELDS = 'code,product_name,brands,nutriments,serving_size,serving_quantity';
function fromOff(p) {
  const n = p.nutriments || {};
  const g = (k) => (n[`${k}_100g`] != null ? Number(n[`${k}_100g`]) : null);
  let kcal = g('energy-kcal');
  if (kcal == null && g('energy') != null) kcal = g('energy') / 4.184;
  const mg = (k) => (g(k) != null ? g(k) * 1000 : null);
  const per100 = {
    kcal, protein: g('proteins'), carbs: g('carbohydrates'), fat: g('fat'),
    fiber: g('fiber'), sugar: g('sugars'), satFat: g('saturated-fat'),
    cholesterol: mg('cholesterol'), sodium: mg('sodium'), potassium: mg('potassium'),
    calcium: mg('calcium'), iron: mg('iron'), magnesium: mg('magnesium'), vitC: mg('vitamin-c'),
    vitD: g('vitamin-d') != null ? g('vitamin-d') * 1e6 : null,
  };
  for (const k of Object.keys(per100)) if (per100[k] == null || Number.isNaN(per100[k])) delete per100[k];
  const brands = Array.isArray(p.brands) ? p.brands : String(p.brands || '').split(',');
  const servings = [];
  const sq = Number(p.serving_quantity);
  if (sq > 0) servings.push({ label: p.serving_size || `1 serving (${sq} g)`, g: sq });
  return {
    id: `off:${p.code}`,
    name: p.product_name || 'Unnamed product',
    brand: brands.map((b) => b.replace(/^[a-z]{2}:/, '').trim()).filter(Boolean).join(', '),
    source: 'off',
    barcode: p.code,
    per100,
    servings,
  };
}

export async function searchOFF(q) {
  const url = `https://search.openfoodfacts.org/search?q=${encodeURIComponent(q)}&page_size=20&fields=${OFF_FIELDS}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Open Food Facts search failed (${r.status})`);
  const d = await r.json();
  return (d.hits || []).map(fromOff).filter((f) => f.per100.kcal != null && f.name);
}

const normCode = (c) => String(c).replace(/^0+/, '');

export async function lookupBarcode(state, code, usdaKey) {
  const mine = Object.values(state.foods).find((f) => f.barcode && normCode(f.barcode) === normCode(code));
  if (mine) return mine;
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`);
    if (r.ok) {
      const d = await r.json();
      if (d.status === 1 && d.product) {
        const f = fromOff({ ...d.product, code: d.product.code || code });
        if (f.per100.kcal != null) return f;
      }
    }
  } catch { /* fall through to USDA */ }
  try {
    const res = await searchUSDA(code, usdaKey, { branded: true });
    const hit = res.find((f) => f.barcode && normCode(f.barcode) === normCode(code));
    if (hit) return hit;
  } catch { /* not found */ }
  return null;
}

// ---- Recipes ----
// recipe = { id, name, items: [{ food, grams }], servings, cookedWeight? }
export function recipeToFood(r) {
  const rawGrams = r.items.reduce((a, i) => a + i.grams, 0) || 1;
  const total = addNutrients(r.items.map((i) => scale(i.food.per100, i.grams)));
  const weight = r.cookedWeight || rawGrams;
  const per100 = {};
  for (const k of Object.keys(total)) per100[k] = (total[k] * 100) / weight;
  const servings = [{ label: '1 serving', g: weight / (r.servings || 1) }];
  if (r.servings > 1) servings.push({ label: 'Whole recipe', g: weight });
  return { id: `recipe:${r.id}`, name: r.name, brand: 'Recipe', source: 'recipe', recipeId: r.id, per100, servings };
}

// Units always available for any food.
export function servingOptions(food) {
  return [...(food.servings || []), { label: 'g', g: 1 }, { label: 'oz', g: 28.3495 }];
}
