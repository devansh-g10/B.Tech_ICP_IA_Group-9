import { PDFParse } from 'pdf-parse'

async function extract(data) {
  const parser = new PDFParse({
    data: Uint8Array.from(data), isEvalSupported: false, stopAtErrors: true,
    useSystemFonts: false, verbosity: 0,
  })
  try {
    const result = await parser.getText()
    const text = result.pages.map((page) => page.text).join('\n\n').trim()
    if (!/[\p{L}\p{N}]/u.test(text)) return { problem: 'This PDF has no selectable text. Export a text-based PDF or enter the profile manually.' }
    // Avoid splitting a surrogate pair when limiting the Gemini input.
    return { text: text.slice(0, 60000).replace(/[\uD800-\uDBFF]$/, '') }
  } catch {
    return { problem: 'This PDF could not be read. Upload an unencrypted, undamaged PDF.' }
  } finally {
    await parser.destroy()
  }
}

const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
process.stdout.write(JSON.stringify(await extract(Buffer.concat(chunks))))

