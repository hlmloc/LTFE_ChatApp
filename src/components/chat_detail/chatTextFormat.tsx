import {
    Bold,
    Code,
    Italic,
    Link,
    List,
    Strikethrough,
} from "lucide-react";

export type Format = "bold" | "italic" | "strike" | "code" | "list" | "link";

export const FORMATS = [
    { id: "bold", label: "In đậm", icon: Bold },
    { id: "italic", label: "In nghiêng", icon: Italic },
    { id: "strike", label: "Gạch ngang", icon: Strikethrough },
    { id: "code", label: "Code", icon: Code },
    { id: "list", label: "Danh sách", icon: List },
    { id: "link", label: "Liên kết", icon: Link },
] as const;

export function applyTextFormat(
    text: string,
    start: number,
    end: number,
    format: Format
): { nextText: string; nextSelection: [number, number] } {
    const selected = text.slice(start, end);

    if (format === "list") {
        const lineStart = text.lastIndexOf("\n", start - 1) + 1;
        const nextLine = text.indexOf("\n", end);
        const lineEnd = nextLine === -1 ? text.length : nextLine;
        const source = text.slice(lineStart, lineEnd);
        const formatted = source
            .split("\n")
            .map((line) => (line.startsWith("- ") ? line : `- ${line}`))
            .join("\n");
        const offset = formatted.length - source.length;
        const cursor = start + (source.startsWith("- ") ? 0 : 2);

        return {
            nextText: text.slice(0, lineStart) + formatted + text.slice(lineEnd),
            nextSelection: [
                start === end ? cursor : lineStart,
                start === end ? cursor : end + offset,
            ],
        };
    }

    if (format === "link") {
        const title = selected || "liên kết";
        const replacement = `[${title}](https://)`;
        const urlStart = start + title.length + 3;

        return {
            nextText: text.slice(0, start) + replacement + text.slice(end),
            nextSelection: [urlStart, urlStart + 8],
        };
    }

    const codeBlock = selected.includes("\n");
    const markers = {
        bold: ["**", "**", "văn bản"],
        italic: ["*", "*", "văn bản"],
        strike: ["~~", "~~", "văn bản"],
        code: codeBlock
            ? [
                start === 0 || text[start - 1] === "\n" ? "```\n" : "\n```\n",
                end === text.length || text[end] === "\n" ? "\n```" : "\n```\n",
                "code",
            ]
            : ["`", "`", "code"],
    } as const;

    const [before, after, placeholder] = markers[format];
    const content = selected || placeholder;

    return {
        nextText: text.slice(0, start) + before + content + after + text.slice(end),
        nextSelection: [
            start + before.length,
            start + before.length + content.length,
        ],
    };
}