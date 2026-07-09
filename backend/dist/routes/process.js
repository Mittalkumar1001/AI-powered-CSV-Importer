import { Router } from 'express';
import { processBatchWithGemini, suggestMappingWithGemini } from '../services/gemini.js';
const router = Router();
router.post('/auto-map', async (req, res) => {
    try {
        const { headers, samples } = req.body;
        if (!headers || !Array.isArray(headers)) {
            return res.status(400).json({ error: 'Invalid payload: headers must be an array.' });
        }
        const mapping = await suggestMappingWithGemini(headers, samples || []);
        return res.json({ mapping });
    }
    catch (error) {
        console.error('Error suggesting mapping:', error);
        return res.status(500).json({
            error: 'Failed to auto-detect mappings.',
            details: error.message || String(error),
        });
    }
});
router.post('/process-batch', async (req, res) => {
    try {
        const { records, mapping } = req.body;
        if (!records || !Array.isArray(records)) {
            return res.status(400).json({ error: 'Invalid payload: records must be an array.' });
        }
        if (records.length === 0) {
            return res.json({
                processed: [],
                skippedCount: 0,
                processedCount: 0,
            });
        }
        // Call Gemini API to process the batch
        const processedRaw = await processBatchWithGemini(records, mapping);
        // Apply rule 7: Skip invalid records (records containing neither email nor mobile number)
        const validProcessed = [];
        let skippedCount = 0;
        for (const record of processedRaw) {
            const hasEmail = typeof record.email === 'string' && record.email.trim().length > 0;
            const hasMobile = typeof record.mobile === 'string' && record.mobile.trim().length > 0;
            if (!hasEmail && !hasMobile) {
                skippedCount++;
            }
            else {
                // Double-check email/mobile cleanups or field validations
                validProcessed.push({
                    ...record,
                    email: record.email ? record.email.trim() : '',
                    mobile: record.mobile ? record.mobile.trim() : '',
                    crm_status: record.crm_status || 'DID_NOT_CONNECT',
                    data_source: record.data_source || '',
                    created_at: record.created_at || new Date().toISOString(),
                    crm_note: record.crm_note ? record.crm_note.trim() : '',
                });
            }
        }
        return res.json({
            processed: validProcessed,
            processedCount: validProcessed.length,
            skippedCount: skippedCount,
        });
    }
    catch (error) {
        console.error('Error processing batch:', error);
        return res.status(500).json({
            error: 'Failed to process batch.',
            details: error.message || String(error),
        });
    }
});
export default router;
