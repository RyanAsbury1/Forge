// AI food logging through OpenRouter (openrouter.ai), using the key you paste in Settings.
// The key stays in this app's storage on your phone and is left out of backups. Photos and
// descriptions you send go to OpenRouter and the model provider you pick; nothing else does.
const API = 'https://openrouter.ai/api/v1';

// Preferred vision models, cheapest-good first. Whatever OpenRouter currently lists wins:
// if none of these exist any more, Forge picks the cheapest model that accepts images.
const PREFERRED = [
  'google/gemini-2.5-flash', 'google/gemini-2.0-flash-001', 'openai/gpt-4.1-mini', 'openai/gpt-4o-mini',
  'anthropic/claude-haiku-4.5', 'anthropic/claude-3.5-haiku', 'qwen/qwen2.5-vl-72b-instruct',
];

let modelCache = null;
export async function visionModels() {
  if (modelCache) return modelCache;
  const r = await fetch(`${API}/models`);
  if (!r.ok) throw new Error(`Couldn't load the model list (${r.status})`);
  const j = await r.json();
  const list = (j.data || []).filter((m) => (m.architecture?.input_modalities || []).includes('image')
    && (m.architecture?.output_modalities || ['text']).includes('text'))
    .map((m) => ({
      id: m.id, name: m.name || m.id,
      price: (Number(m.pricing?.prompt) || 0) * 1e6 + (Number(m.pricing?.completion) || 0) * 1e6 * 0.3,
    }));
  list.sort((a, b) => {
    const pa = PREFERRED.indexOf(a.id);
    const pb = PREFERRED.indexOf(b.id);
    if (pa >= 0 || pb >= 0) return (pa < 0 ? 99 : pa) - (pb < 0 ? 99 : pb);
    return a.price - b.price;
  });
  modelCache = list;
  return list;
}
export async function suggestedModel() {
  const list = await visionModels();
  return list.find((m) => PREFERRED.includes(m.id))?.id || list.find((m) => m.price > 0)?.id || list[0]?.id || null;
}

export const blobToDataUrl = (blob) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(fr.result);
  fr.onerror = () => rej(fr.error);
  fr.readAsDataURL(blob);
});

function parseJson(text) {
  if (!text) throw new Error('The model sent an empty answer. Try again.');
  const cleaned = text.replace(/```(?:json)?/gi, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('The model didn’t return food data. Try again or describe it differently.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

async function chat({ key, model, system, content }) {
  if (!key) throw new Error('Add your OpenRouter key in Settings → AI Food Logging first.');
  const useModel = model || await suggestedModel();
  if (!useModel) throw new Error('No image-capable model is available on OpenRouter right now.');
  const r = await fetch(`${API}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Forge' },
    body: JSON.stringify({
      model: useModel, temperature: 0.2, max_tokens: 1200,
      messages: [{ role: 'system', content: system }, { role: 'user', content }],
    }),
  });
  if (!r.ok) {
    let msg = `${r.status}`;
    try { msg = (await r.json()).error?.message || msg; } catch { /* keep status */ }
    if (r.status === 401) throw new Error('OpenRouter didn’t accept the key. Check it in Settings → AI Food Logging.');
    if (r.status === 402) throw new Error('Your OpenRouter account is out of credits.');
    throw new Error(`OpenRouter error: ${msg}`);
  }
  const j = await r.json();
  return { data: parseJson(j.choices?.[0]?.message?.content), model: useModel };
}

const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n >= 0 ? n : 0;
};

const ESTIMATE_PROMPT = `You estimate the nutrition of meals for a food diary.
Split the meal into separate foods. For each, estimate a realistic portion and its nutrition using typical USDA values.
Answer with JSON only, no other text, in exactly this shape:
{"items":[{"name":"Grilled chicken breast","amount":"1 breast (about 170 g)","grams":170,"kcal":280,"protein":53,"carbs":0,"fat":6,"fiber":0}],"note":"one short sentence on anything uncertain"}
Numbers are for the whole portion. Use 0 when a nutrient is absent. If something is ambiguous, pick the most common version and say so in the note.`;

// Describe or photograph a meal → estimated items.
export async function estimateMeal({ key, model, text, image }) {
  const content = [];
  if (text) content.push({ type: 'text', text: `Meal: ${text.slice(0, 600)}` });
  if (image) content.push({ type: 'image_url', image_url: { url: image } });
  if (!text) content.push({ type: 'text', text: 'Estimate the foods in this photo.' });
  const { data, model: used } = await chat({ key, model, system: ESTIMATE_PROMPT, content });
  const items = (data.items || []).slice(0, 15).map((x) => ({
    name: String(x.name || 'Food').slice(0, 80), amount: String(x.amount || '').slice(0, 60), grams: num(x.grams),
    n: (({ n = {} }) => ({
      kcal: num(x.kcal ?? x.calories ?? n.kcal ?? n.calories), protein: num(x.protein ?? n.protein), carbs: num(x.carbs ?? x.carbohydrates ?? n.carbs ?? n.carbohydrates),
      fat: num(x.fat ?? n.fat), fiber: num(x.fiber ?? n.fiber),
    }))(x),
  })).filter((x) => x.n.kcal > 0 || x.n.protein > 0);
  if (!items.length) throw new Error('No foods recognized. Try a clearer photo or a short description.');
  return { items, note: data.note ? String(data.note).slice(0, 200) : '', model: used };
}

const LABEL_PROMPT = `You read Nutrition Facts labels. Copy the values for ONE serving exactly as printed.
Answer with JSON only, in exactly this shape (null for anything not on the label):
{"name":"product name if visible","brand":"brand if visible","servingLabel":"2/3 cup","servingG":55,"kcal":230,"protein":3,"carbs":37,"fat":8,"fiber":4,"sugar":12,"satFat":1,"sodium":160,"cholesterol":0,"potassium":240}
servingG is grams per serving (convert from mL only if the label gives grams too). Sodium, cholesterol and potassium are mg.`;

export async function readLabel({ key, model, image }) {
  const { data } = await chat({
    key, model, system: LABEL_PROMPT,
    content: [{ type: 'image_url', image_url: { url: image } }, { type: 'text', text: 'Read this label.' }],
  });
  if (data.kcal == null) throw new Error('Couldn’t read calories from that photo. Get the whole panel in frame, flat and in focus.');
  const out = {};
  for (const k of ['servingG', 'kcal', 'protein', 'carbs', 'fat', 'fiber', 'sugar', 'satFat', 'sodium', 'cholesterol', 'potassium']) {
    out[k] = data[k] == null ? null : num(data[k]);
  }
  return { ...out, name: String(data.name || '').slice(0, 80), brand: String(data.brand || '').slice(0, 60), servingLabel: String(data.servingLabel || '1 serving').slice(0, 40) };
}
