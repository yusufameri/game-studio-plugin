import { z } from 'zod';

const GeminiImagePartSchema = z.object({
  inlineData: z
    .object({
      mimeType: z.string(),
      data: z.string(),
    })
    .optional(),
  inline_data: z
    .object({
      mime_type: z.string(),
      data: z.string(),
    })
    .optional(),
});

const GeminiResponseSchema = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z.array(GeminiImagePartSchema).optional(),
          })
          .optional(),
      }),
    )
    .optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .optional(),
});

const ImagenResponseSchema = z.object({
  predictions: z
    .array(
      z.object({
        bytesBase64Encoded: z.string(),
        mimeType: z.string().optional(),
      }),
    )
    .optional(),
  error: z
    .object({
      message: z.string().optional(),
    })
    .optional(),
});

export interface GeneratedImageResult {
  buffer: Buffer;
  mimeType: string;
  model: string;
}

export async function generateImageWithGemini(params: {
  apiKey: string;
  model: string;
  prompt: string;
  aspectRatio?: '16:9' | '1:1' | '4:3' | '3:4';
}): Promise<GeneratedImageResult> {
  const { apiKey, model, prompt, aspectRatio = '16:9' } = params;
  const trimmedModel = model.trim() || 'gemini-2.5-flash-image';

  // Imagen models use :predict endpoint; Gemini native image models use :generateContent
  if (trimmedModel.startsWith('imagen-')) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(trimmedModel)}:predict`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: {
          sampleCount: 1,
          aspectRatio,
        },
      }),
    });

    const json: unknown = await res.json();
    const parsed = ImagenResponseSchema.safeParse(json);
    if (!res.ok) {
      const msg = parsed.success ? parsed.data.error?.message : undefined;
      throw new Error(msg || `Imagen API failed with HTTP ${res.status}`);
    }
    const prediction = parsed.success ? parsed.data.predictions?.[0] : undefined;
    if (!prediction?.bytesBase64Encoded) {
      throw new Error('Imagen API returned no image bytes.');
    }
    return {
      buffer: Buffer.from(prediction.bytesBase64Encoded, 'base64'),
      mimeType: prediction.mimeType || 'image/png',
      model: trimmedModel,
    };
  }

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(trimmedModel)}:generateContent`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [{ text: `${prompt}\n\nAspect ratio: ${aspectRatio}. Render a clean, high-craft visual frame with no overlaid UI text unless explicitly asked.` }],
        },
      ],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
      },
    }),
  });

  const json: unknown = await res.json();
  const parsed = GeminiResponseSchema.safeParse(json);
  if (!res.ok) {
    const msg = parsed.success ? parsed.data.error?.message : undefined;
    throw new Error(msg || `Gemini API failed with HTTP ${res.status}`);
  }

  const parts = parsed.success ? parsed.data.candidates?.[0]?.content?.parts ?? [] : [];
  for (const part of parts) {
    if (part.inlineData?.data) {
      return {
        buffer: Buffer.from(part.inlineData.data, 'base64'),
        mimeType: part.inlineData.mimeType || 'image/png',
        model: trimmedModel,
      };
    }
    if (part.inline_data?.data) {
      return {
        buffer: Buffer.from(part.inline_data.data, 'base64'),
        mimeType: part.inline_data.mime_type || 'image/png',
        model: trimmedModel,
      };
    }
  }

  throw new Error(`Model ${trimmedModel} returned no image output. Verify the model supports image generation.`);
}
