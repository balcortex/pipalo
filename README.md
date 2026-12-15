# Pípalo

**Demo en vivo (HTTPS):** https://pipalo.amplify.app

**Pípalo** es un juego web interactivo pensado para que niñas y niños de **3 a 5 años** en hogares de habla hispana aprendan sus primeras palabras en inglés jugando con **Pipo** el cachorro, **sin necesidad de saber leer** ni crear cuentas.

---

## Cómo se juega

1. **Acceso directo en móvil y escritorio:** al abrir https://pipalo.amplify.app entras directo al cuarto de Pipo, sin menús complejos ni descargas.
2. **Primer toque y saludo:** Pipo aparece con un aura dorada y una manita animada indicando que puedes tocarlo. Al primer toque (en móvil o PC), Pipo te saluda con su voz bilingüe de Amazon Polly (*"¡Hola! Soy Pipo. Tócame o usa el micrófono para jugar."*).
3. **Juego táctil e ilustraciones originales:** explora **23 animales y frutas** ilustrados en SVG plano original, **8 colores pintables**, **números del 1 al 5** y respuestas **Sí / No** animadas con la carita de Pipo.
4. **Pedagogía gentil sin castigos:** si el niño se equivoca al contar, Pipo nunca penaliza ni muestra cruces rojas; atenúa la opción ya probada y anima con calma (*"Casi. Contemos juntos."*).
5. **Voz manos libres con escucha activa por turnos:** al activar el micrófono, este se pausa automáticamente con un ícono tachado mientras Pipo habla —fortaleciendo el hábito de escuchar instrucciones hasta el final— y se reabre solo para recibir respuestas en español o en inglés.
6. **Celebraciones exclusivas al hablar en inglés:** tocar la pantalla o responder en español siempre funciona con cariño, pero **pronunciar una palabra en inglés** desbloquea una de **5 celebraciones a pantalla completa** (confetti, fuegos artificiales, burbujas arcoíris, corazones/notas y lluvia de estrellas), con:
   - **Medallón visual con el dibujo de la palabra** (cero texto, pensado para pre-lectores).
   - **Explosión festiva desde ambas esquinas** y baile extendido de Pipo.
   - **5 fanfarrias de victoria** generadas en vivo con Web Audio API (respetando el botón de silencio).

---

## Arquitectura en vivo en AWS (`us-east-2`)

Pípalo corre 100% sin servidor con **5 servicios activos de AWS**:

```mermaid
flowchart LR
  Browser["Navegador (Móvil / Escritorio)<br/>TypeScript · SVGs · GSAP · Web Audio · IndexedDB"]
  Amplify["1. AWS Amplify Gen 3<br/>pipalo.amplify.app · CloudFront HTTPS + AWS WAF"]
  APIGW["2. Amazon API Gateway (HTTP API)<br/>Throttling: 3 req/s (burst 6)"]
  Lambda["3. AWS Lambda (Python 3.11)<br/>FastAPI + Mangum + Pydantic"]
  Bedrock["4. Amazon Bedrock<br/>amazon.nova-lite-v1:0 (JSON estricto)"]
  Polly["5. Amazon Polly (Mia)<br/>Voz bilingüe SSML (plantillas aprobadas)"]

  Browser -- "GET /* (App 1.5 MB + clips base)" --> Amplify
  Browser -- "POST /v1/* (HTTPS + CORS)" --> APIGW
  APIGW --> Lambda
  Lambda -- "Reto, ánimo y estilo" --> Bedrock
  Lambda -- "IDs de plantillas validadas" --> Polly
```

| # | Servicio de AWS | Función en producción |
| :-: | :--- | :--- |
| 1 | **AWS Amplify Gen 3** | Sirve la app web (`1.5 MB`) y 80+ clips base de voz con sincronía labial en `https://pipalo.amplify.app`, usando **Amazon CloudFront** (HTTPS global) y **AWS WAF** administrado. |
| 2 | **Amazon API Gateway (HTTP API)** | Expone `/v1/*` por HTTPS hacia Lambda con límite estricto de **3 req/s (burst 6)** para proteger el presupuesto. |
| 3 | **AWS Lambda (Python 3.11)** | Ejecuta FastAPI sin servidor, aplica CORS restringido a `https://*.amplify.app` y valida cada petición y respuesta con Pydantic. |
| 4 | **Amazon Bedrock (`amazon.nova-lite-v1:0`)** | Selecciona cada reto (`kind`, `item`, `color`, `count`, `motion`, `mood`, `style`) en JSON estricto contra el catálogo aprobado. |
| 5 | **Amazon Polly (`Mia`)** | Sintetiza en vivo la voz bilingüe (`es-MX` + `<lang xml:lang="en-US">`) únicamente a partir de IDs de plantillas revisadas; rechaza texto libre con `HTTP 422`. |

Para más detalles técnicos, consulta [CURRENT_ARCHITECTURE.md](CURRENT_ARCHITECTURE.md) y [AI_SAFETY.md](AI_SAFETY.md).

---

## Seguridad infantil y privacidad

- **Cero texto libre de IA hacia el niño:** Bedrock solo elige IDs del catálogo cerrado y Polly solo sintetiza plantillas revisadas por humanos.
- **Privacidad desde el diseño:** sin cuentas obligatorias, sin datos personales (PII) y sin grabaciones ni transcripciones infantiles enviadas o guardadas en la nube.
- **Progreso local:** el avance del perfil invitado vive únicamente en `IndexedDB` en el dispositivo.
- **Resiliencia:** funciona 100% táctil sin micrófono, respeta `prefers-reduced-motion` y cuenta con respaldo local automático si falla la conexión con AWS.

---

## Estado actual vs. Roadmap

**Funcionando hoy en vivo:**
- Despliegue público en https://pipalo.amplify.app con los 5 servicios de AWS en `us-east-2`.
- Cuarto interactivo de Pipo (23 objetos, 8 colores, conteo 1–5, Sí/No, enseñanza bilingüe explícita).
- Voz manos libres por turnos + 5 celebraciones con medallón visual y fanfarrias Web Audio.
- Pruebas automatizadas en verde (`11` tests en Vitest, `21` tests en pytest y pruebas Playwright).

**Próximos pasos ([ROADMAP.md](ROADMAP.md)):**
- Episodios temáticos adicionales (Desayuno de Pipo, parque, familia).
- Panel de progreso para madres y padres con sincronización opcional por cuenta familiar (Cognito + DynamoDB).
- Respaldo de reconocimiento de voz multi-navegador (Amazon Transcribe) previa revisión de consentimiento.

---

## Ejecutar en local

Requisitos: **Node.js 22+**, **Python 3.11** y **uv**.

```powershell
uv venv --python 3.11
uv pip install -r backend/requirements.txt
npm ci
npm run build
.\.venv\Scripts\python.exe -m uvicorn backend.preview:app --host 127.0.0.1 --port 8787 --no-access-log
```

Abre `http://127.0.0.1:8787` en tu navegador. Para activar Bedrock y Polly en vivo en local, define `$env:PIPALO_BEDROCK = '1'` y `$env:PIPALO_POLLY = '1'` antes de iniciar Uvicorn.

### Pruebas automatizadas

```powershell
npm test
.\.venv\Scripts\python.exe -m pytest backend
```

### Despliegue en AWS

```powershell
# Frontend (AWS Amplify Gen 3 -> https://pipalo.amplify.app)
aws amplifygen3 deploy -e production

# Backend (AWS Lambda + API Gateway HTTP API)
.\.venv\Scripts\python.exe infra/bundle_lambda.py
.\.venv\Scripts\python.exe infra/deploy.py
```
