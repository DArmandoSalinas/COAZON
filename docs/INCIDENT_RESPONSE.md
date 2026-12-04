# Incident response

Draft playbook. Pending professional review. Fill the names before launch. Do not publish this file with real secrets.

## Contacts to fill in

| Role | Who |
|---|---|
| Incident lead | [[DPO_OR_PRIVACY_OFFICER]] |
| Privacy mailbox | [[PRIVACY_EMAIL]] |
| Engineering | the person who can rotate `SECRET_KEY` and the database password |
| Counsel | the reviewer of the legal pages |
| EU/UK representative | [[EU_REPRESENTATIVE]] / [[UK_REPRESENTATIVE]], once appointed |

## 1. Detect

Sources: Sentry, Railway logs (after the scrubber), a user email, a processor notice. Health values should not be in those logs. If they are, that is part of the incident.

## 2. Contain

- Revoke the leaked credential. Rotate `SECRET_KEY` (this signs everyone out), database password, OpenAI key, Sentry DSN if needed.
- Stop the affected deploy if the hole is still open.
- Snapshot the database only if counsel says the copy itself is safe to hold.

## 3. Assess

Write down: what data, how many people, which countries, whether health data left the processors, and whether the scrubber failed. The deletion receipt and consent tables are in scope if copied. Do not put the health values in the incident ticket; refer to record ids.

## 4. Notify

Working timelines. Counsel confirms the trigger and the text before anything is sent.

| Regime | Who | When |
|---|---|---|
| GDPR / UK GDPR | Supervisory authority, and people when the risk is high | 72 hours to the authority from becoming aware, where the duty applies |
| FTC Health Breach Notification Rule | The people affected and the FTC | As the Rule requires for a health-app breach. Confirm the current clock with counsel before send |
| Mexico (LFPDPPP, SABG) | The affected people | As the current law requires. Confirm the SABG notice, if any, with counsel |
| Brazil (LGPD) | ANPD and the affected people when the legal trigger is met | Confirm the current ANPD clock with counsel |

Use the templates below. Send from [[PRIVACY_EMAIL]]. Keep a copy of what was sent and when.

## Template (ES)

Asunto: Aviso sobre tus datos en COAZON

Hola. El [fecha] detectamos un incidente que pudo afectar datos de tu cuenta COAZON. Qué pasó: [una frase, sin valores de salud]. Qué datos: [categorías, no los valores]. Qué hicimos: [contención]. Qué puedes hacer: cambiar tu contraseña si te pedimos entrar de nuevo, y escribir a [[PRIVACY_EMAIL]]. COAZON no diagnostica y este correo no es una instrucción médica. Si tienes síntomas, llama al número de emergencia de tu país.

## Template (EN)

Subject: Notice about your COAZON data

Hello. On [date] we found an incident that may have affected data in your COAZON account. What happened: [one sentence, no health values]. Which data: [categories, not the values]. What we did: [containment]. What you can do: reset your password if we ask you to sign in again, and write to [[PRIVACY_EMAIL]]. COAZON does not diagnose, and this email is not a medical instruction. If you have symptoms, call your local emergency number.
