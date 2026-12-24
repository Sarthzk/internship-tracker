"""Skills a posting names, found by a fixed list: nothing is inferred, and no model is asked.

A name is only listed when the text really says it. Words that are also ordinary English
("react", "swift", "excel", "spark") are matched in the form that means the skill.
"""

from __future__ import annotations

import re

MAX_SKILLS = 5

_ANY_CASE = {
    "Python": r"python",
    "Java": r"java(?![\s-]?script)",
    "JavaScript": r"java[\s-]?script",
    "TypeScript": r"typescript",
    "Go": r"golang",
    "Kotlin": r"kotlin",
    "SQL": r"(?:my|postgre|no)?sql",
    "Node.js": r"node\.?js",
    "Angular": r"angular(?:js)?",
    "HTML": r"html5?",
    "CSS": r"css3?",
    "AWS": r"aws|amazon web services",
    "Azure": r"azure",
    "GCP": r"gcp|google cloud",
    "Docker": r"docker",
    "Kubernetes": r"kubernetes",
    "Linux": r"linux",
    "Git": r"git(?:hub|lab)?",
    "Machine learning": r"machine[\s-]learning",
    "Deep learning": r"deep[\s-]learning",
    "PyTorch": r"pytorch",
    "TensorFlow": r"tensorflow",
    "NLP": r"nlp|natural language processing",
    "Computer vision": r"computer vision",
    "LLMs": r"llms?|large language models?",
    "Data structures": r"data structures?",
    "Algorithms": r"algorithms",
    "Power BI": r"power\s?bi",
    "Tableau": r"tableau",
    "Spark": r"apache spark|pyspark",
    "REST APIs": r"rest(?:ful)?\s+apis?",
    "Excel": r"(?:ms|microsoft|advanced) excel",
    "Verilog": r"verilog",
    "SystemVerilog": r"system[\s-]?verilog",
    "VHDL": r"vhdl",
    "FPGA": r"fpgas?",
    "MATLAB": r"matlab",
    "Embedded systems": r"embedded (?:systems?|software|c)",
    "Figma": r"figma",
    "SolidWorks": r"solidworks",
    "AutoCAD": r"autocad",
}
_EXACT_CASE = {
    "C++": r"C\+\+",
    "C#": r"C#",
    "React": r"React(?:\.?js| Native)?(?! to\b)",
    "Rust": r"Rust",
    "Swift": r"SwiftUI|Swift(?=[^.]{0,80}\biOS\b)",
    "RTL": r"RTL",
}
# Whole words: not glued to another letter or digit on either side.
_PATTERNS = [
    (name, re.compile(rf"(?<![A-Za-z0-9])(?:{body})(?![A-Za-z0-9+#])", flags))
    for table, flags in ((_ANY_CASE, re.IGNORECASE), (_EXACT_CASE, 0))
    for name, body in table.items()
]


def find_skills(text: str) -> list[str]:
    """Up to MAX_SKILLS, in the order the text first names them."""
    found = [(m.start(), name) for name, pattern in _PATTERNS if (m := pattern.search(text))]
    return [name for _, name in sorted(found)[:MAX_SKILLS]]
