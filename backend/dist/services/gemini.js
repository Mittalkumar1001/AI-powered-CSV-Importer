import dotenv from 'dotenv';
dotenv.config();
const CURRENT_DATE_REF = '2026-07-07T14:47:59+05:30';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/**
 * Custom error indicating a non-retryable client error (e.g. 400 Bad Request, 401 Unauthorized)
 */
class ClientError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ClientError';
    }
}
/**
 * Robust wrapper around fetch to handle API calls with exponential backoff and automatic
 * handling of 429 Quota Exceeded errors using RetryInfo values provided by Gemini.
 * If a model's free quota is exhausted (daily/minute), it will fall back to secondary models.
 */
async function callGeminiWithRetry(userPrompt, systemInstruction, responseSchema) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
        throw new Error('GEMINI_API_KEY is not defined in the environment variables.');
    }
    // Redundancy models list
    const models = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.5-flash-lite'];
    let modelIndex = 0;
    const maxRetries = 3;
    while (modelIndex < models.length) {
        const currentModel = models[modelIndex];
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${currentModel}:generateContent?key=${apiKey}`;
        let attempt = 0;
        console.log(`[Gemini API] Dispatching request using model: ${currentModel}`);
        while (attempt <= maxRetries) {
            attempt++;
            try {
                const response = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        contents: [
                            {
                                role: 'user',
                                parts: [{ text: userPrompt }],
                            },
                        ],
                        systemInstruction: {
                            parts: [{ text: systemInstruction }],
                        },
                        generationConfig: {
                            responseMimeType: 'application/json',
                            responseSchema: responseSchema,
                        },
                    }),
                });
                if (response.status === 429) {
                    const errorText = await response.text();
                    let isDailyLimit = false;
                    let retryDelayMs = 20000; // Default 20s for free tier
                    try {
                        const errObj = JSON.parse(errorText);
                        const details = errObj.error?.details;
                        if (Array.isArray(details)) {
                            // Check if it's a daily limit exhaustion
                            const quotaFailure = details.find((d) => d['@type']?.includes('QuotaFailure'));
                            if (quotaFailure && JSON.stringify(quotaFailure).includes('GenerateRequestsPerDay')) {
                                isDailyLimit = true;
                            }
                            const retryInfo = details.find((d) => d['@type']?.includes('RetryInfo'));
                            if (retryInfo && retryInfo.retryDelay) {
                                const seconds = parseFloat(retryInfo.retryDelay);
                                if (!isNaN(seconds)) {
                                    retryDelayMs = seconds * 1000 + 1000; // Add 1s buffer
                                }
                            }
                        }
                    }
                    catch (_) { }
                    // If daily quota limit exceeded, fall back to next model immediately
                    if (isDailyLimit && modelIndex < models.length - 1) {
                        console.warn(`[Quota Exhausted] Daily limit reached for ${currentModel}. Falling back to next model...`);
                        break; // Break inner loop to try the next model
                    }
                    if (attempt > maxRetries) {
                        if (modelIndex < models.length - 1) {
                            console.warn(`[Rate Limit] Max retries reached for ${currentModel}. Falling back to next model...`);
                            break; // Break inner loop to try next model
                        }
                        throw new Error(`Gemini API rate limit exceeded. Max retries reached. details: ${errorText}`);
                    }
                    console.warn(`[429 Quota Exceeded] Attempt ${attempt}/${maxRetries} failed for ${currentModel}. Retrying in ${(retryDelayMs / 1000).toFixed(1)}s...`);
                    await sleep(retryDelayMs);
                    continue;
                }
                if (!response.ok) {
                    const errorText = await response.text();
                    // Client errors (400-499 except 429) should NOT be retried
                    if (response.status >= 400 && response.status < 500) {
                        throw new ClientError(`Gemini API client error (${response.status}): ${errorText}`);
                    }
                    throw new Error(`Gemini API server error (${response.status}): ${errorText}`);
                }
                const result = (await response.json());
                if (result.error) {
                    throw new Error(`Gemini API returned error: ${result.error.message}`);
                }
                const contentText = result.candidates?.[0]?.content?.parts?.[0]?.text;
                if (!contentText) {
                    throw new Error('Gemini API returned empty response contents');
                }
                return contentText;
            }
            catch (err) {
                if (err.name === 'ClientError') {
                    throw err; // Do not retry or fallback on client errors
                }
                if (attempt > maxRetries) {
                    if (modelIndex < models.length - 1) {
                        console.warn(`[Error] Max retries reached for ${currentModel} on error: ${err.message}. Falling back to next model...`);
                        break; // Break inner loop to try next model
                    }
                    throw err;
                }
                console.warn(`Attempt ${attempt}/${maxRetries} failed with error: ${err.message || err}. Retrying in 5s...`);
                await sleep(5000);
            }
        }
        // Switch to next model
        modelIndex++;
    }
    throw new Error('Failed to get response from Gemini API: all models and retries exhausted.');
}
/**
 * Fallback local javascript parser that cleans, maps and standardizes lead records matching enums,
 * date mappings and aggregations locally if the Gemini API daily limits are exhausted.
 */
function processBatchLocally(records, columnMapping) {
    const refDate = new Date(CURRENT_DATE_REF);
    const nameKey = columnMapping?.name || 'name';
    const emailKey = columnMapping?.email || 'email';
    const mobileKey = columnMapping?.mobile || 'mobile';
    const statusKey = columnMapping?.crm_status || 'crm_status';
    const sourceKey = columnMapping?.data_source || 'data_source';
    const dateKey = columnMapping?.created_at || 'created_at';
    const noteKey = columnMapping?.crm_note || 'crm_note';
    return records.map(record => {
        // Helper to fetch value matching mapped keys or general heuristics
        const getVal = (key, alternatives) => {
            if (record[key] !== undefined)
                return String(record[key]);
            for (const alt of alternatives) {
                const foundKey = Object.keys(record).find(k => k.toLowerCase().replace(/[\s_-]/g, '') === alt.toLowerCase());
                if (foundKey)
                    return String(record[foundKey]);
            }
            return '';
        };
        const rawName = getVal(nameKey, ['fullname', 'leadname', 'name', 'client', 'customer']);
        const rawEmail = getVal(emailKey, ['emailaddresses', 'emailaddress', 'email', 'mail']);
        const rawMobile = getVal(mobileKey, ['phonenumbers', 'phonenumber', 'phone', 'mobile', 'contact', 'tel', 'mobile_without_country_code']);
        const rawCountryCode = getVal('country_code', ['countrycode', 'phonecode', 'dialcode', 'country_code']);
        const rawStatus = getVal(statusKey, ['leadstatus', 'status', 'stage', 'progress', 'crm_status']);
        const rawSource = getVal(sourceKey, ['sourcechannel', 'source', 'medium', 'channel', 'data_source']);
        const rawDate = getVal(dateKey, ['createddate', 'createdat', 'date', 'created', 'time', 'created_at']);
        const rawNotes = getVal(noteKey, ['remarks', 'notes', 'comment', 'description', 'desc', 'crm_note']);
        // Extract multiple emails
        const emails = rawEmail.split(/[,;\s]+/).map(e => e.trim()).filter(e => e.includes('@'));
        const firstEmail = emails[0] || '';
        const extraEmails = emails.slice(1);
        // Extract multiple mobile numbers
        const phones = rawMobile.split(/[,;]+/).map(p => p.trim()).filter(p => p.length > 0);
        const cleanPhone = (p) => p.replace(/[^\d+ ]/g, '').trim();
        let firstMobile = phones[0] ? cleanPhone(phones[0]) : '';
        const extraPhones = phones.slice(1).map(cleanPhone).filter(p => p.length > 0);
        // Prepend country code if available and phone does not already start with '+'
        if (firstMobile && rawCountryCode && !firstMobile.startsWith('+')) {
            const cleanCC = rawCountryCode.trim().replace(/[^\d+]/g, '');
            const formattedCC = cleanCC.startsWith('+') ? cleanCC : '+' + cleanCC;
            firstMobile = formattedCC + firstMobile;
        }
        // CRM Status mapping
        let crmStatus = 'DID_NOT_CONNECT';
        const statusLower = (rawStatus.toLowerCase() + ' ' + rawNotes.toLowerCase()).trim();
        if (statusLower.includes('sold') || statusLower.includes('done') || statusLower.includes('close') || statusLower.includes('won') || statusLower.includes('sale')) {
            crmStatus = 'SALE_DONE';
        }
        else if (statusLower.includes('wrong') || statusLower.includes('invalid') || statusLower.includes('archive') || statusLower.includes('fake') || statusLower.includes('bad')) {
            crmStatus = 'BAD_LEAD';
        }
        else if (statusLower.includes('interest') || statusLower.includes('follow') || statusLower.includes('callback') || statusLower.includes('qualified') || statusLower.includes('hot')) {
            crmStatus = 'GOOD_LEAD_FOLLOW_UP';
        }
        else if (statusLower.includes('busy') || statusLower.includes('no pick') || statusLower.includes('disconnect') || statusLower.includes('not connect')) {
            crmStatus = 'DID_NOT_CONNECT';
        }
        // Data Source mapping
        let dataSource = '';
        const sourceLower = (rawSource.toLowerCase() + ' ' + rawNotes.toLowerCase()).trim();
        if (sourceLower.includes('demand')) {
            dataSource = 'leads_on_demand';
        }
        else if (sourceLower.includes('meridian')) {
            dataSource = 'meridian_tower';
        }
        else if (sourceLower.includes('eden')) {
            dataSource = 'eden_park';
        }
        else if (sourceLower.includes('varah')) {
            dataSource = 'varah_swamy';
        }
        else if (sourceLower.includes('sarjapur')) {
            dataSource = 'sarjapur_plots';
        }
        // Relative Date Parsing
        let createdAt = CURRENT_DATE_REF;
        const dateLower = rawDate.toLowerCase().trim();
        if (dateLower === 'today' || dateLower === 'now') {
            createdAt = CURRENT_DATE_REF;
        }
        else if (dateLower === 'yesterday') {
            const yesterday = new Date(refDate.getTime() - 24 * 60 * 60 * 1000);
            createdAt = yesterday.toISOString();
        }
        else if (dateLower.includes('week') && dateLower.includes('ago')) {
            const match = dateLower.match(/(\d+)\s+week/);
            if (match) {
                const weeks = parseInt(match[1]);
                const past = new Date(refDate.getTime() - weeks * 7 * 24 * 60 * 60 * 1000);
                createdAt = past.toISOString();
            }
        }
        else if (rawDate) {
            const parsed = new Date(rawDate);
            if (!isNaN(parsed.getTime())) {
                createdAt = parsed.toISOString();
            }
        }
        // CRM Notes aggregation
        let crmNote = rawNotes.trim();
        if (extraEmails.length > 0) {
            crmNote += (crmNote ? ' ' : '') + `[Extra Emails: ${extraEmails.join(', ')}]`;
        }
        if (extraPhones.length > 0) {
            crmNote += (crmNote ? ' ' : '') + `[Extra Phones: ${extraPhones.join(', ')}]`;
        }
        crmNote = crmNote.replace(/\r?\n/g, '\\n');
        return {
            name: rawName.trim(),
            email: firstEmail,
            mobile: firstMobile,
            crm_status: crmStatus,
            data_source: dataSource,
            created_at: createdAt,
            crm_note: crmNote
        };
    });
}
/**
 * Clean and normalize a batch of raw records using Gemini.
 */
export async function processBatchWithGemini(records, columnMapping) {
    // Define the JSON schema for Gemini structured output
    const responseSchema = {
        type: 'OBJECT',
        properties: {
            processed_records: {
                type: 'ARRAY',
                description: 'List of cleaned and mapped lead records',
                items: {
                    type: 'OBJECT',
                    properties: {
                        name: { type: 'STRING', description: 'Full name of the contact' },
                        email: { type: 'STRING', description: 'First or primary email address found. Blank if none.' },
                        mobile: { type: 'STRING', description: 'First or primary mobile number found. Blank if none.' },
                        crm_status: {
                            type: 'STRING',
                            enum: ['GOOD_LEAD_FOLLOW_UP', 'DID_NOT_CONNECT', 'BAD_LEAD', 'SALE_DONE'],
                            description: 'Mapped CRM status based on notes, raw status, or communication history.'
                        },
                        data_source: {
                            type: 'STRING',
                            description: 'Mapped source. Must map to exactly one of: leads_on_demand, meridian_tower, eden_park, varah_swamy, sarjapur_plots. If none match confidently, leave blank ("").'
                        },
                        created_at: {
                            type: 'STRING',
                            description: 'JS-convertible date. If messy/relative (e.g. yesterday), resolve relative to ' + CURRENT_DATE_REF + '. Default to current date if missing.'
                        },
                        crm_note: {
                            type: 'STRING',
                            description: 'Appended remarks, extra phones, extra emails, and other useful details. Format extra emails as [Extra Emails: ...] and extra phones as [Extra Phones: ...]. Ensure no physical line breaks (escape as \\n).'
                        }
                    },
                    required: ['name', 'email', 'mobile', 'crm_status', 'data_source', 'created_at', 'crm_note']
                }
            }
        },
        required: ['processed_records']
    };
    const systemInstruction = `You are an expert CRM Data Engineer. Your job is to parse, clean, normalize, and map a batch of raw lead records into a strict standardized JSON format according to these rules:

1. Allowed CRM Status Values:
Must map to exactly one of: GOOD_LEAD_FOLLOW_UP, DID_NOT_CONNECT, BAD_LEAD, SALE_DONE.
Infer the status intelligently from the raw status, notes, remarks, or contact logs. If no status can be inferred, default to DID_NOT_CONNECT.

2. Allowed Data Source Values:
Must map to exactly one of: leads_on_demand, meridian_tower, eden_park, varah_swamy, sarjapur_plots.
If none match confidently, leave it empty string (""). Do not hallucinate or use any other values.

3. Date Format:
created_at must be formatted as a valid date string that is convertible using JavaScript's new Date(created_at).
Prefer ISO 8601 format (e.g., "YYYY-MM-DDTHH:mm:ss.sssZ") or standard date-only strings like "YYYY-MM-DD".
If the raw date is messy or relative (e.g., "yesterday", "2 weeks ago", "15-June-2023"), convert it to the corresponding absolute date relative to the reference time: ${CURRENT_DATE_REF}. If no date is found, use the current date: "${CURRENT_DATE_REF}".

4. CRM Notes:
Use crm_note to store:
- Original remarks/notes/comments
- Any useful information that does not fit another field
- Extra email addresses (all emails after the first one)
- Extra mobile numbers (all numbers after the first one)

5. Multiple Emails or Mobile Numbers:
If multiple email addresses exist in the lead:
- Use the first email for the email field.
- Append all remaining emails to crm_note in the format: "[Extra Emails: email2, email3]".
If multiple mobile numbers exist:
- Use the first mobile number for the mobile field.
- Append all remaining numbers to crm_note in the format: "[Extra Phones: phone2, phone3]".

6. CSV Compatibility:
Ensure the values are safe for CSV generation. Avoid introducing physical line breaks. If a line break is necessary, escape it as "\\n" rather than a literal newline, so each record maps to a single CSV row.

7. Extraction and Matching:
Extract name, email, and mobile accurately from the raw data.
- If a record contains neither email nor mobile number, return empty strings for both. (The caller will filter these out, but still format them correctly in the JSON array as empty).
- Clean up phone numbers to only contain numbers, spaces, and optionally '+' prefix (e.g., no letters or weird symbols, unless they are extensions or part of the note).
- Combine country codes and mobile numbers if they are stored in separate columns in the raw record (e.g. if there is a "country_code" column and a "mobile_without_country_code" column, combine them into a single mobile number like "+91 9876543210").
- Use the provided column mapping (if any) to help match headers.`;
    const userPrompt = `
Current Reference Date/Time: ${CURRENT_DATE_REF}

${columnMapping ? `User-Defined Column Mapping:
${JSON.stringify(columnMapping, null, 2)}` : ''}

Raw Records to Process:
${JSON.stringify(records, null, 2)}
`;
    const aiPromise = async () => {
        const contentText = await callGeminiWithRetry(userPrompt, systemInstruction, responseSchema);
        const parsed = JSON.parse(contentText);
        if (!parsed.processed_records || !Array.isArray(parsed.processed_records)) {
            throw new Error('Response JSON does not contain processed_records array');
        }
        return parsed.processed_records;
    };
    const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('AI Processing Timeout (8s limit)')), 8000);
    });
    try {
        return await Promise.race([aiPromise(), timeoutPromise]);
    }
    catch (err) {
        // If Gemini API fails for any reason (429 rate limit, 403 leaked key, etc.), fall back to local normalizer
        console.warn(`[Gemini API Failed/Timed out] Falling back to local script parser for processing. Details: ${err.message}`);
        return processBatchLocally(records, columnMapping);
    }
}
/**
 * Call Gemini to intelligently map raw headers to CRM target columns.
 */
export async function suggestMappingWithGemini(headers, samples) {
    const responseSchema = {
        type: 'OBJECT',
        properties: {
            mapping: {
                type: 'OBJECT',
                properties: {
                    name: { type: 'STRING', description: 'Raw header matching name' },
                    email: { type: 'STRING', description: 'Raw header matching email' },
                    mobile: { type: 'STRING', description: 'Raw header matching phone/mobile number' },
                    crm_status: { type: 'STRING', description: 'Raw header matching status/stage' },
                    data_source: { type: 'STRING', description: 'Raw header matching lead source' },
                    created_at: { type: 'STRING', description: 'Raw header matching date created' },
                    crm_note: { type: 'STRING', description: 'Raw header matching remarks/notes/comments' }
                },
                required: ['name', 'email', 'mobile', 'crm_status', 'data_source', 'created_at', 'crm_note']
            }
        },
        required: ['mapping']
    };
    const systemInstruction = `You are a database migration tool. Given a list of CSV headers and a few sample records, determine which raw headers map to these standard CRM fields:
- name (holds lead's full name)
- email (holds lead's email address)
- mobile (holds lead's phone/mobile number)
- crm_status (holds status, stage, or communication progress)
- data_source (holds origin of lead, channel, or medium)
- created_at (holds lead registration timestamp/date)
- crm_note (holds general remarks, comments, notes, details, description, etc.)

For each standard field, return the exact name of the raw CSV header that matches it, or an empty string if there is no matching header. Do not guess columns that do not exist. Return the mapping as a structured JSON object.`;
    const userPrompt = `
Headers:
${JSON.stringify(headers, null, 2)}

Sample Records:
${JSON.stringify(samples, null, 2)}
`;
    const aiPromise = async () => {
        const contentText = await callGeminiWithRetry(userPrompt, systemInstruction, responseSchema);
        const parsed = JSON.parse(contentText);
        return parsed.mapping;
    };
    const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => reject(new Error('AI Mapping Timeout (6s limit)')), 6000);
    });
    try {
        return await Promise.race([aiPromise(), timeoutPromise]);
    }
    catch (err) {
        // If Gemini API fails for any reason (429 rate limit, 403 leaked key, etc.), fall back to local heuristic mapping helper
        console.warn(`[Gemini API Failed/Timed out] Falling back to local heuristic mapping. Details: ${err.message}`);
        const mapping = {
            name: '', email: '', mobile: '', crm_status: '', data_source: '', created_at: '', crm_note: ''
        };
        const lowerHeaders = headers.map(h => h.toLowerCase().replace(/[\s_-]/g, ''));
        const findMatch = (keywords) => {
            for (const kw of keywords) {
                const idx = lowerHeaders.findIndex(h => h.includes(kw));
                if (idx !== -1)
                    return headers[idx];
            }
            return '';
        };
        mapping.name = findMatch(['fullname', 'leadname', 'name', 'client', 'customer']);
        mapping.email = findMatch(['emailaddresses', 'emailaddress', 'email', 'mail']);
        mapping.mobile = findMatch(['phonenumbers', 'phonenumber', 'phone', 'mobile', 'contact', 'tel']);
        mapping.crm_status = findMatch(['leadstatus', 'status', 'stage', 'progress']);
        mapping.data_source = findMatch(['sourcechannel', 'source', 'medium', 'channel']);
        mapping.created_at = findMatch(['createddate', 'createdat', 'date', 'created', 'time']);
        mapping.crm_note = findMatch(['remarks', 'notes', 'comment', 'description', 'desc']);
        return mapping;
    }
}
