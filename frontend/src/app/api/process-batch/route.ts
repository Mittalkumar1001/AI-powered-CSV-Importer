import { NextResponse } from 'next/server';
import { processBatchWithGemini, ProcessedRecord } from '../gemini';

export async function POST(request: Request) {
  try {
    const { records, mapping } = await request.json();

    if (!records || !Array.isArray(records)) {
      return NextResponse.json({ error: 'Invalid payload: records must be an array.' }, { status: 400 });
    }

    if (records.length === 0) {
      return NextResponse.json({
        processed: [],
        skippedCount: 0,
        processedCount: 0,
      });
    }

    // Call Gemini API to process the batch
    const processedRaw = await processBatchWithGemini(records, mapping);

    // Apply rule 7: Skip invalid records (records containing neither email nor mobile number)
    const validProcessed: ProcessedRecord[] = [];
    let skippedCount = 0;

    for (const record of processedRaw) {
      const hasEmail = typeof record.email === 'string' && record.email.trim().length > 0;
      const hasMobile = typeof record.mobile === 'string' && record.mobile.trim().length > 0;

      if (!hasEmail && !hasMobile) {
        skippedCount++;
      } else {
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

    return NextResponse.json({
      processed: validProcessed,
      processedCount: validProcessed.length,
      skippedCount: skippedCount,
    });
  } catch (error: any) {
    console.error('Error processing batch in Route Handler:', error);
    return NextResponse.json({
      error: 'Failed to process batch.',
      details: error.message || String(error),
    }, { status: 500 });
  }
}
