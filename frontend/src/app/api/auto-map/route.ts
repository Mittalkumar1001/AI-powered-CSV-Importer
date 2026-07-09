import { NextResponse } from 'next/server';
import { suggestMappingWithGemini } from '../gemini';

export async function POST(request: Request) {
  try {
    const { headers, samples } = await request.json();

    if (!headers || !Array.isArray(headers)) {
      return NextResponse.json({ error: 'Invalid payload: headers must be an array.' }, { status: 400 });
    }

    const mapping = await suggestMappingWithGemini(headers, samples || []);
    return NextResponse.json({ mapping });
  } catch (error: any) {
    console.error('Error suggesting mapping in Route Handler:', error);
    return NextResponse.json({
      error: 'Failed to auto-detect mappings.',
      details: error.message || String(error),
    }, { status: 500 });
  }
}
