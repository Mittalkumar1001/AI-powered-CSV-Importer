import { jest } from '@jest/globals';
import { processBatchWithGemini } from './gemini.js';
describe('processBatchWithGemini', () => {
    let originalFetch;
    beforeAll(() => {
        originalFetch = global.fetch;
    });
    afterAll(() => {
        global.fetch = originalFetch;
    });
    beforeEach(() => {
        process.env.GEMINI_API_KEY = 'test-api-key';
    });
    it('should successfully parse and clean lead records from Gemini response', async () => {
        const mockProcessed = [
            {
                name: 'John Doe',
                email: 'john@example.com',
                mobile: '+1234567890',
                crm_status: 'GOOD_LEAD_FOLLOW_UP',
                data_source: 'leads_on_demand',
                created_at: '2026-07-07T00:00:00.000Z',
                crm_note: 'Remarks: Interested. [Extra Emails: john.backup@example.com]'
            }
        ];
        const mockResponseText = JSON.stringify({
            processed_records: mockProcessed
        });
        const mockResponse = {
            ok: true,
            json: async () => ({
                candidates: [
                    {
                        content: {
                            parts: [
                                {
                                    text: mockResponseText
                                }
                            ]
                        }
                    }
                ]
            })
        };
        global.fetch = jest.fn().mockImplementation(() => Promise.resolve(mockResponse));
        const rawRecords = [
            {
                'Full Name': 'John Doe',
                'Email Address': 'john@example.com, john.backup@example.com',
                'Phone Number': '+1234567890',
                'Status': 'interested',
                'Source': 'leads_on_demand',
                'Created': 'today'
            }
        ];
        const mapping = {
            name: 'Full Name',
            email: 'Email Address',
            mobile: 'Phone Number',
            crm_status: 'Status',
            data_source: 'Source',
            created_at: 'Created'
        };
        const results = await processBatchWithGemini(rawRecords, mapping);
        expect(global.fetch).toHaveBeenCalledTimes(1);
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('John Doe');
        expect(results[0].crm_status).toBe('GOOD_LEAD_FOLLOW_UP');
        expect(results[0].crm_note).toContain('john.backup@example.com');
    });
    it('should fall back to local normalizer if GEMINI_API_KEY is missing', async () => {
        delete process.env.GEMINI_API_KEY;
        const rawRecords = [{ name: 'John Doe', email: 'john@example.com' }];
        const results = await processBatchWithGemini(rawRecords);
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('John Doe');
    });
    it('should fall back to local normalizer if Gemini API responds with non-ok status', async () => {
        const mockResponse = {
            ok: false,
            status: 400,
            text: async () => 'API Key Invalid'
        };
        global.fetch = jest.fn().mockImplementation(() => Promise.resolve(mockResponse));
        const rawRecords = [{ name: 'Sarah Smith', email: 'sarah@example.com' }];
        const results = await processBatchWithGemini(rawRecords);
        expect(results).toHaveLength(1);
        expect(results[0].name).toBe('Sarah Smith');
    });
});
