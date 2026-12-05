# App Store — español

Source of truth: mobile/store.config.js (EAS Metadata). This file mirrors it for review.

Nombre: COAZON

Subtítulo: Presión, glucosa y medicinas

Texto promocional: Registra presión, glucosa, peso y medicamentos, recibe recordatorios y lleva a tu consulta un resumen claro. Comparte con tu familia solo si tú quieres.

Descripción:

COAZON ayuda a personas adultas a llevar un registro claro de sus mediciones y medicamentos, y a llegar a la consulta con un resumen ordenado.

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

Política de datos de salud del consumidor: https://coazon.app/legal/consumer-health-data

Palabras clave: presión arterial,glucosa,peso,medicamentos,recordatorio,pastillas,diario,reporte,familia,cuidador

Categoría: Health & Fitness

Precio y disponibilidad: gratis · solo México y Estados Unidos.

URLs: marketing https://coazon.app · support https://coazon.app/legal/support · privacy https://coazon.app/legal/privacy

Clasificación por edad: 18+ (solo adultos, igual que la edad mínima). Información médica o de tratamiento: poco frecuente/leve; temas de salud o bienestar: sí.

Notas para App Review (en inglés; el correo y la contraseña de demostración se cargan desde un archivo privado al publicar, nunca en git):

Demo account (United States, pre-filled with 14 days of sample data): sign in with the email and password above. New accounts can be created only for Mexico or the United States (the launch scope); pick "United States" at sign-up.

What COAZON is: a personal log and reminder app for adults (18+). It is not a medical device and does not diagnose, prescribe, or recommend doses.

Alerts: deterministic, rule-based comparisons of a reading the person typed against limits the person reviewed and confirmed (reference values are labeled as general and editable). A very low or very high glucose also shows a fixed safety message with the local emergency number (911 in MX/US). No AI is involved in alerts.

AI (optional): off by default. It only transcribes a prescription photo or a typed note into fields the person reviews before saving, after a separate opt-in consent. If the AI service is unavailable the app keeps working and the AI buttons are hidden.

Family sharing (optional): More > Family sharing. The patient creates a one-time code, approves the person who accepted it, chooses what is shared, and can revoke at any time; caregivers have read-only access. Testing acceptance needs a second account.

Account deletion: More > Privacy and data > Delete account. Also on the web: https://coazon.app/legal/delete-account

Health data stays on our server for app functionality only; no tracking, no ads, no data sale.
