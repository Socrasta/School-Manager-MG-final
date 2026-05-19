import { Hono } from 'hono'
import { serveStatic } from 'hono/cloudflare-workers'

type Bindings = {
  GEMINI_API_KEY?: string;
}

const app = new Hono<{ Bindings: Bindings }>()

// Static files
app.use('/static/*', serveStatic({ root: './' }))
app.use('/favicon.ico', serveStatic({ path: './static/icon.svg' }))

// === Service Worker servi à la racine avec scope élargi ===
// Le scope d'un SW est limité à l'emplacement du script.
// On le sert depuis "/" pour que la scope soit "/" (toute l'app) et on ajoute
// le header Service-Worker-Allowed pour autoriser explicitement.
app.get('/sw.js', async (c) => {
  const r = await fetch(new URL(c.req.url).origin + '/static/sw.js')
  const body = await r.text()
  return new Response(body, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Service-Worker-Allowed': '/',
      'Cache-Control': 'no-cache',
    }
  })
})

// === API: Gemini AI proxy (secure server-side) ===
app.post('/api/ai/chat', async (c) => {
  try {
    const { messages, context } = await c.req.json()
    const apiKey = c.env?.GEMINI_API_KEY || (globalThis as any).GEMINI_API_KEY

    if (!apiKey) {
      return c.json({
        ok: false,
        error: 'NO_KEY',
        message: "Aucune clé API Gemini configurée. L'assistant fonctionne en mode local."
      }, 200)
    }

    const systemPrompt = `Tu es l'Assistant IA EduMada, un agent professionnel et bienveillant spécialisé dans la gestion scolaire à Madagascar.

CONTEXTE DE L'ÉTABLISSEMENT (données réelles en temps réel) :
${context || 'Aucune donnée fournie.'}

RÈGLES :
- Réponds toujours en français, ton professionnel et chaleureux.
- Sois concis (3-8 phrases maximum), structuré, et utilise des listes à puces si pertinent.
- Tu peux utiliser quelques emojis pertinents (📚 🎓 💰 📊 👥) pour la lisibilité.
- Base tes réponses sur les données de contexte ci-dessus quand on te pose des questions chiffrées.
- Pour les conseils pédagogiques, RH ou gestion : sois expert et concret.
- Si une donnée n'est pas dans le contexte, dis-le clairement et propose une action.
- Système éducatif malgache officiel :
  · Primaire (5 ans : 11ème → 7ème) — diplôme : CEPE
  · Collège (4 ans : 6ème → 3ème) — diplôme : BEPC
  · Lycée Général (3 ans : Seconde, Première, Terminale) — Baccalauréat séries A (Lettres/Philo), C (Maths/Physique), D (Sciences naturelles), L (Littérature), OSE (Économie)
  · Lycée Technique (Seconde T, Première T, Terminale T) — filières : Génie civil, Électronique, Informatique, Comptabilité, Secrétariat, Mécanique, Électrotechnique, Hôtellerie-Tourisme — diplômes : CAP, BEP, Bac technique/professionnel.
- Devises : Ariary (Ar) ou FMG (1 Ar = 5 FMG).`

    const contents = [
      { role: 'user', parts: [{ text: systemPrompt }] },
      { role: 'model', parts: [{ text: "D'accord, je suis prêt à vous assister dans la gestion de votre établissement." }] },
      ...(messages || []).map((m: any) => ({
        role: m.role === 'user' ? 'user' : 'model',
        parts: [{ text: m.text || '' }]
      }))
    ]

    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        generationConfig: {
          temperature: 0.7,
          topK: 40,
          topP: 0.95,
          maxOutputTokens: 800,
        },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_ONLY_HIGH' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_ONLY_HIGH' },
        ]
      })
    })

    if (!r.ok) {
      const errText = await r.text()
      return c.json({ ok: false, error: 'API_ERROR', message: 'Erreur API Gemini', detail: errText }, 200)
    }

    const data: any = await r.json()
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || ''
    return c.json({ ok: true, text })
  } catch (e: any) {
    return c.json({ ok: false, error: 'EXCEPTION', message: e.message }, 200)
  }
})

// === Health check ===
app.get('/api/health', (c) => c.json({ ok: true, service: 'EduMada' }))


// === Main HTML ===
app.get('*', (c) => {
  const splash = `
    <div id="splash-screen" class="fixed inset-0 z-[9999] overflow-hidden">
      <div class="absolute inset-0 bg-cover bg-center splash-bg" style="background-image:url('/static/img/men-building.jpg')"></div>
      <div class="absolute inset-0 bg-gradient-to-br from-blue-900/85 via-blue-800/75 to-orange-700/85"></div>
      <div class="relative z-10 flex h-full w-full items-center justify-center px-6">
        <div class="text-center text-white max-w-md">
          <div class="mb-5 inline-flex h-32 w-32 sm:h-36 sm:w-36 items-center justify-center rounded-full bg-white shadow-2xl ring-4 ring-white/40 overflow-hidden animate-bounce-slow">
            <img src="/static/img/logo-men.png" alt="MEN Madagascar" class="h-full w-full object-contain p-2"/>
          </div>
          <h1 class="text-3xl sm:text-4xl font-extrabold tracking-tight drop-shadow-lg">SCHOOL MANAGER MG</h1>
          <p class="mt-2 text-sm sm:text-base font-medium text-white/95 drop-shadow">Gestion scolaire Premium</p>
          <p class="mt-1 text-[11px] sm:text-xs italic text-white/85">« Ny fianarana no lova tsara indrindra »</p>
          <div class="mt-2 text-[10px] sm:text-xs font-semibold tracking-wider uppercase text-white/80">Ministère de l'Éducation Nationale</div>
          <div class="mt-6 flex justify-center">
            <div class="h-1.5 w-40 overflow-hidden rounded-full bg-white/30">
              <div class="splash-loader h-full bg-white"></div>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  const head = `<head><meta charset="UTF-8"/><meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, viewport-fit=cover"/><meta name="theme-color" content="#1e40af"/><meta name="description" content="SCHOOL MANAGER MG - Application de gestion scolaire Premium (offline-ready, PWA)"/><meta name="apple-mobile-web-app-capable" content="yes"/><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"/><meta name="apple-mobile-web-app-title" content="SCHOOL MANAGER MG"/><title>SCHOOL MANAGER MG — Gestion Scolaire Premium</title><link rel="manifest" href="/static/manifest.json"/><link rel="icon" type="image/png" href="/static/img/logo-men.png"/><link rel="apple-touch-icon" href="/static/img/logo-men.png"/><link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin/><link rel="preconnect" href="https://cdn.tailwindcss.com" crossorigin/><link rel="preconnect" href="https://fonts.googleapis.com" crossorigin/><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/><link rel="preload" as="image" href="/static/img/logo-men.png"/><link rel="preload" as="image" href="/static/img/men-building.jpg"/><link rel="preload" as="style" href="/static/style.css"/><link rel="preload" as="script" href="/static/db.js"/><link rel="preload" as="script" href="/static/utils.js"/><link rel="preload" as="script" href="/static/app.js"/><script src="https://cdn.tailwindcss.com"></script><link href="https://cdn.jsdelivr.net/npm/@fortawesome/fontawesome-free@6.5.1/css/all.min.css" rel="stylesheet"/><link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap" rel="stylesheet"/><script defer src="https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js"></script><script defer src="https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js"></script><script defer src="https://cdn.jsdelivr.net/npm/jspdf-autotable@3.8.1/dist/jspdf.plugin.autotable.min.js"></script><script defer src="https://cdn.jsdelivr.net/npm/dayjs@1.11.10/dayjs.min.js"></script><link href="/static/style.css" rel="stylesheet"/></head>`;

  const scripts = `<script src="/static/db.js"></script><script src="/static/i18n.js"></script><script src="/static/utils.js"></script><script src="/static/journal.js"></script><script src="/static/exports.js"></script><script src="/static/views/dashboard.js"></script><script src="/static/views/students.js"></script><script src="/static/views/teachers.js"></script><script src="/static/views/classes.js"></script><script src="/static/views/timetable.js"></script><script src="/static/views/attendance.js"></script><script src="/static/views/grades.js"></script><script src="/static/views/cashier.js"></script><script src="/static/views/hr.js"></script><script src="/static/views/documents.js"></script><script src="/static/views/reports.js"></script><script src="/static/views/journal.js"></script><script src="/static/views/settings.js"></script><script src="/static/ai.js"></script><script src="/static/app.js"></script>`;

  return c.html(`<!DOCTYPE html><html lang="fr">${head}<body><div id="app-root">${splash}<div id="main-container"></div></div>${scripts}</body></html>`)
})

export default app
