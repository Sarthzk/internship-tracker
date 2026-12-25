/* Skill names a text mentions, from a fixed list (the same one as tracker/skills.py). The kit uses it to
 * refuse a claim of a skill the resume never names. */
const ANY_CASE: Record<string, string> = {
	Python: "python",
	Java: "java(?![\\s-]?script)",
	JavaScript: "java[\\s-]?script",
	TypeScript: "typescript",
	Go: "golang",
	Kotlin: "kotlin",
	SQL: "(?:my|postgre|no)?sql",
	"Node.js": "node\\.?js",
	Angular: "angular(?:js)?",
	HTML: "html5?",
	CSS: "css3?",
	AWS: "aws|amazon web services",
	Azure: "azure",
	GCP: "gcp|google cloud",
	Docker: "docker",
	Kubernetes: "kubernetes",
	Linux: "linux",
	Git: "git(?:hub|lab)?",
	"Machine learning": "machine[\\s-]learning",
	"Deep learning": "deep[\\s-]learning",
	PyTorch: "pytorch",
	TensorFlow: "tensorflow",
	NLP: "nlp|natural language processing",
	"Computer vision": "computer vision",
	LLMs: "llms?|large language models?",
	"Data structures": "data structures?",
	Algorithms: "algorithms",
	"Power BI": "power\\s?bi",
	Tableau: "tableau",
	Spark: "apache spark|pyspark",
	"REST APIs": "rest(?:ful)?\\s+apis?",
	Excel: "(?:ms|microsoft|advanced) excel",
	Verilog: "verilog",
	SystemVerilog: "system[\\s-]?verilog",
	VHDL: "vhdl",
	FPGA: "fpgas?",
	MATLAB: "matlab",
	"Embedded systems": "embedded (?:systems?|software|c)",
	Figma: "figma",
	SolidWorks: "solidworks",
	AutoCAD: "autocad",
};
const EXACT_CASE: Record<string, string> = {
	"C++": "C\\+\\+",
	"C#": "C#",
	React: "React(?:\\.?js| Native)?(?! to\\b)",
	Rust: "Rust",
	Swift: "SwiftUI|Swift(?=[^.]{0,80}\\biOS\\b)",
	RTL: "RTL",
};
const PATTERNS = [[ANY_CASE, "i"] as const, [EXACT_CASE, ""] as const].flatMap(([table, flags]) =>
	Object.entries(table).map(
		([name, body]) =>
			[name, new RegExp(`(?<![A-Za-z0-9])(?:${body})(?![A-Za-z0-9+#])`, flags)] as const,
	),
);

export const skillsIn = (text: string): string[] =>
	PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
