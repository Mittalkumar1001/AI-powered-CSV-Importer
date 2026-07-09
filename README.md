# CRM Lead AI Processor

A powerful and visually stunning web application that allows users to upload messy lead spreadsheets, map raw columns to standard CRM fields, and use Gemini AI to clean, standardize, and format leads.

## Key Features
- **Sleek UI/UX**: High-performance, modern dashboard with dark/light themes.
- **Drag & Drop Upload**: Simple, interactive file uploading with instant local parsing.
- **Intelligent Field Mapping**: Heuristics and AI-driven column mapping to map raw attributes to target CRM properties.
- **Batch Processing Queue**: Divides datasets into small chunks, calling the LLM asynchronously with controlled concurrency (e.g. 2 parallel requests).
- **Retry Mechanism**: Ability to retry failed batches individually or all at once.
- **High Performance Virtualized Table**: A custom virtualized grid that renders large datasets (e.g., 10,000+ rows) instantly at 60fps.
- **No-Hallucination Constraints**: Strictly parses CRM Status, Data Source, Date formats, and notes utilizing Gemini Structured JSON outputs.
- **Dockerized Architecture**: Standard docker-compose configuration for running the complete stack containerized.

---

## Technical Stack
- **Frontend**: Next.js (App Router, TypeScript, CSS Modules/Vanilla CSS, Lucide icons, PapaParse)
- **Backend**: Node.js + Express (TypeScript, TSX watch server, Native ESM support)
- **AI Model**: Google Gemini 2.5 Flash

---

## Allowed Field Enums

### 1. Allowed CRM Status
Only maps to:
- `GOOD_LEAD_FOLLOW_UP`
- `DID_NOT_CONNECT`
- `BAD_LEAD`
- `SALE_DONE`

### 2. Allowed Data Source
Only maps to:
- `leads_on_demand`
- `meridian_tower`
- `eden_park`
- `varah_swamy`
- `sarjapur_plots`
- *Leaves empty if none match.*

### 3. Date Format
`created_at` formatted to be convertible via JavaScript: `new Date(created_at)`.

---

## Setup & Running Guide

### Environment Variables
Create a `.env` file in the `backend/` directory:
```env
GEMINI_API_KEY=your_gemini_api_key_here
PORT=5000
```

### Running Locally

#### 1. Backend Server
```bash
cd backend
npm install
npm run dev
```
Runs at [http://localhost:5000](http://localhost:5000).

#### 2. Next.js Frontend
```bash
cd frontend
npm install
npm run dev
```
Runs at [http://localhost:3000](http://localhost:3000).

#### 3. Run Backend Tests
To execute unit tests:
```bash
cd backend
npm test
```

---

## Running with Docker

Make sure you have Docker and Docker Compose installed.

1. Set your `GEMINI_API_KEY` in your environment:
   - PowerShell: `$env:GEMINI_API_KEY="your_api_key_here"`
   - Bash: `export GEMINI_API_KEY="your_api_key_here"`
2. Start the containers from the project root:
   ```bash
   docker-compose up --build
   ```
3. Open [http://localhost:3000](http://localhost:3000) in your browser.
