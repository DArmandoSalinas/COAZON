# Claims policy

COAZON is a logging, reminder, and communication tool. User-facing copy may say: registrar, recordatorios, ver tendencias de tus registros, preparar un reporte para tu médico, organizar tu información.

## Banned in user-facing copy

diagnose / diagnóstico, detect / detecta, predict / predice, monitor a disease / monitorea tu enfermedad, treat / trata (the verb, not "tratamiento"), cure, prevent heart attack or stroke, "clinically proven", "doctor-approved" unless that claim is true and documented, "HIPAA compliant", "secure as a bank", "100% private".

Alert copy does not use peligro, crisis, hipertensión, or riesgo. It states the reading, the limit the person set, and the local emergency number.

## Allowed exception

A disclaimer line may say the product does not do those things. Example: "COAZON no diagnostica, no prescribe y no es un dispositivo médico."

## Where the test looks

`backend/tests/test_claims_policy.py` scans translations, `legal/*.html`, `docs/store/`, and `backend/ai_service.py`.

`mobile/__tests__/consentFlow.test.ts` scans the translation objects.

Do not describe the product as fully compliant in code, docs, or commit messages.
