/**
 * EAS Metadata (App Store listing) for COAZON. Push with:
 *   eas metadata:push --profile production
 * Launch scope: Mexico and the United States only.
 * The App Review demo credentials are read at push time from a private file
 * outside the repo (COAZON_REVIEW_DEMO_FILE, default ~/coazon_qa/app_review_demo.txt).
 * Never commit them.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

function demoCredentials() {
  const file = process.env.COAZON_REVIEW_DEMO_FILE || path.join(os.homedir(), 'coazon_qa', 'app_review_demo.txt');
  try {
    const text = fs.readFileSync(file, 'utf8');
    const email = /^email:\s*(\S+)/m.exec(text)?.[1];
    const password = /^password:\s*(\S+)/m.exec(text)?.[1];
    if (email && password) return { email, password };
  } catch {
    // fall through to placeholders
  }
  return { email: '[[DEMO_ACCOUNT_EMAIL]]', password: '[[DEMO_ACCOUNT_PASSWORD]]' };
}

const SITE = 'https://coazon.app';
const shots = (lang, files) => ({
  APP_IPHONE_67: files.map((f) => `../marketing/screenshots/${lang}/framed/${f}`),
});

const descriptionEn = `COAZON helps adults keep a clear record of their readings and medications, and bring an organized summary to their doctor.

TRACK WHAT MATTERS TO YOU
• Blood pressure and heart rate
• Glucose, with the moment you choose: fasting, before or after a meal, or bedtime
• Weight in kg or lb
You choose which readings to track.

STAY ON TOP OF YOUR MEDICATIONS
• Medications with schedules and reminders
• Mark doses as taken and see which ones were missed

YOUR LIMITS, YOUR ALERTS
Alerts compare each reading with the limits you set with your doctor. A very low or very high glucose reading also shows a fixed safety message with your local emergency number. Alerts follow fixed rules; no AI decides them.

A SUMMARY FOR YOUR DOCTOR
Your readings and doses from recent weeks in one report, ready to share as a PDF.

FAMILY SHARING (OPTIONAL)
Invite a family member or caregiver to follow your doses, readings, or alerts. You choose what they see, they can only view, and you can remove access at any time.

OPTIONAL AI
Reading a prescription with AI stays off until you turn it on, and you review every field before saving. The app works fully without it.

PRIVACY
We do not sell your data or use it for ads. Export or delete your data from the app at any time.

COAZON does not diagnose, does not prescribe, and is not a medical device. It does not replace your doctor. If you have symptoms, call your local emergency number.

Consumer Health Data Privacy Policy: ${SITE}/legal/consumer-health-data`;

const descriptionEs = `COAZON ayuda a personas adultas a llevar un registro claro de sus mediciones y medicamentos, y a llegar a la consulta con un resumen ordenado.

REGISTRA LO QUE TE IMPORTA
• Presión arterial y frecuencia cardíaca
• Glucosa, con el momento que elijas: en ayunas, antes o después de comer, o al acostarte
• Peso en kg o lb
Tú eliges qué registrar.

LLEVA TUS MEDICAMENTOS AL DÍA
• Medicamentos con horarios y recordatorios
• Marca tus tomas y ve cuáles se te pasaron

TUS LÍMITES, TUS ALERTAS
Las alertas comparan cada medición con los límites que configuraste con tu médico. Una glucosa muy baja o muy alta muestra además un aviso fijo de seguridad con el número de emergencia de tu país. Las alertas siguen reglas fijas; ninguna IA las decide.

UN RESUMEN PARA TU MÉDICO
Tus mediciones y tomas de las últimas semanas en un reporte listo para compartir en PDF.

COMPARTIR CON TU FAMILIA (OPCIONAL)
Invita a un familiar o cuidador a seguir tus tomas, mediciones o alertas. Tú eliges qué ve, solo puede consultar y puedes quitarle el acceso cuando quieras.

IA OPCIONAL
La lectura de recetas con IA está apagada hasta que tú la enciendas, y revisas cada dato antes de guardarlo. La app funciona completa sin ella.

PRIVACIDAD
No vendemos tus datos ni los usamos para anuncios. Exporta o elimina tus datos desde la app cuando quieras.

COAZON no diagnostica, no prescribe y no es un dispositivo médico. No sustituye a tu médico. Si tienes síntomas, llama al número de emergencia de tu país.

Política de datos de salud del consumidor: ${SITE}/legal/consumer-health-data`;

const demo = demoCredentials();

const reviewNotes = `Demo account (United States, pre-filled with 14 days of sample data): sign in with the email and password above. New accounts can be created only for Mexico or the United States (the launch scope); pick "United States" at sign-up.

What COAZON is: a personal log and reminder app for adults (18+). It is not a medical device and does not diagnose, prescribe, or recommend doses.

Alerts: deterministic, rule-based comparisons of a reading the person typed against limits the person reviewed and confirmed (reference values are labeled as general and editable). A very low or very high glucose also shows a fixed safety message with the local emergency number (911 in MX/US). No AI is involved in alerts.

AI (optional): off by default. It only transcribes a prescription photo or a typed note into fields the person reviews before saving, after a separate opt-in consent. If the AI service is unavailable the app keeps working and the AI buttons are hidden.

Family sharing (optional): More > Family sharing. The patient creates a one-time code, approves the person who accepted it, chooses what is shared, and can revoke at any time; caregivers have read-only access. Testing acceptance needs a second account.

Account deletion: More > Privacy and data > Delete account. Also on the web: ${SITE}/legal/delete-account

Health data stays on our server for app functionality only; no tracking, no ads, no data sale.`;

module.exports = {
  configVersion: 0,
  apple: {
    version: '1.0.0',
    copyright: '2026 Diego Armando Salinas Lugo',
    categories: ['HEALTH_AND_FITNESS'],
    advisory: {
      alcoholTobaccoOrDrugUseOrReferences: 'NONE',
      contests: 'NONE',
      gamblingSimulated: 'NONE',
      gunsOrOtherWeapons: 'NONE',
      medicalOrTreatmentInformation: 'INFREQUENT_OR_MILD',
      profanityOrCrudeHumor: 'NONE',
      sexualContentGraphicAndNudity: 'NONE',
      sexualContentOrNudity: 'NONE',
      horrorOrFearThemes: 'NONE',
      matureOrSuggestiveThemes: 'NONE',
      violenceCartoonOrFantasy: 'NONE',
      violenceRealisticProlongedGraphicOrSadistic: 'NONE',
      violenceRealistic: 'NONE',
      unrestrictedWebAccess: false,
      gambling: false,
      lootBox: false,
      advertising: false,
      ageAssurance: false,
      healthOrWellnessTopics: true,
      messagingAndChat: false,
      parentalControls: false,
      userGeneratedContent: false,
      // Required by App Store Connect API since Sep 2026 (AgeRatingDeclaration).
      // COAZON has no social feed or content amplification; family sharing is invite-only and read-only.
      socialMedia: false,
      socialMediaAgeRestricted: false,
      kidsAgeBand: null,
      ageRatingOverride: 'SEVENTEEN_PLUS',
      koreaAgeRatingOverride: 'NONE',
      ageRatingOverrideV2: 'EIGHTEEN_PLUS',
    },
    info: {
      'es-MX': {
        title: 'COAZON',
        subtitle: 'Presión, glucosa y medicinas',
        promoText: 'Registra presión, glucosa, peso y medicamentos, recibe recordatorios y lleva a tu consulta un resumen claro. Comparte con tu familia solo si tú quieres.',
        description: descriptionEs,
        keywords: ['presión arterial', 'glucosa', 'peso', 'medicamentos', 'recordatorio', 'pastillas', 'diario', 'reporte', 'familia', 'cuidador'],
        marketingUrl: SITE,
        supportUrl: `${SITE}/legal/support`,
        privacyPolicyUrl: `${SITE}/legal/privacy`,
        screenshots: shots('es', ['01-hoy.png', '02-medicinas.png', '03-metricas.png', '04-reporte.png', '05-registro.png', '06-limites.png', '07-privacidad.png']),
      },
      'en-US': {
        title: 'COAZON',
        subtitle: 'Pressure, glucose & meds log',
        promoText: 'Log blood pressure, glucose, weight, and medications, get reminders, and bring a clear summary to your doctor. Share with family only if you want to.',
        description: descriptionEn,
        keywords: ['blood pressure', 'glucose', 'weight', 'medication', 'reminder', 'pill', 'diary', 'report', 'family', 'caregiver'],
        marketingUrl: SITE,
        supportUrl: `${SITE}/legal/support`,
        privacyPolicyUrl: `${SITE}/legal/privacy`,
        screenshots: shots('en', ['01-today.png', '02-medications.png', '03-metrics.png', '04-report.png', '05-log.png', '06-limits.png', '07-privacy.png']),
      },
    },
    release: { automaticRelease: false },
    review: {
      firstName: 'Diego Armando',
      lastName: 'Salinas Lugo',
      email: 'salinas.diegoarmando03@hotmail.com',
      phone: '+52 81 1988 3223',
      demoUsername: demo.email,
      demoPassword: demo.password,
      demoRequired: true,
      notes: reviewNotes,
    },
  },
};
