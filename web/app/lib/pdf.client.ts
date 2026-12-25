// `.client` keeps pdf.js (1 MB) out of the Worker.
/** Read a PDF in the browser; the file itself is never uploaded. Loaded only when one is picked. */
export async function pdfText(file: File): Promise<string> {
	const [pdfjs, worker] = await Promise.all([
		import("pdfjs-dist/legacy/build/pdf.mjs"),
		import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
	]);
	pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
	const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
	const pages: string[] = [];
	for (let n = 1; n <= Math.min(doc.numPages, 5); n++) {
		const content = await (await doc.getPage(n)).getTextContent();
		pages.push(
			content.items
				.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : ""))
				.join("")
				.trim(),
		);
	}
	return pages.join("\n");
}
