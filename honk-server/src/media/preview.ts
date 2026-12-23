import sharp from 'sharp';
import { contactSheet, type RenderResult } from './compose.js';

// What the agent and the user look at: one card at a readable size, or every
// slide side by side. Small, because it travels inside the tool reply.
export async function previewImage(rendered: RenderResult[]): Promise<Buffer> {
  return rendered.length > 1
    ? contactSheet(rendered)
    : sharp(rendered[0].buffer).resize({ width: 720, withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
}
