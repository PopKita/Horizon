import { strToU8, zipSync } from "fflate";

// Inline strings keep formula-like test input literal, including leading = and +.
export function workbook(rows) {
  const base = "http://schemas.openxmlformats.org/";
  const sheet = base + "spreadsheetml/2006/main";
  const rel = base + "officeDocument/2006/relationships";
  const type = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const relationships = (kind, target) => strToU8(`<Relationships xmlns="${base}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/${kind}" Target="${target}"/></Relationships>`);
  const cells = rows.map((row, i) => "<row r=\"" + (i + 1) + "\">" + row.map((value, j) => {
    const text = String(value ?? "").replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    return `<c r="${String.fromCharCode(65+j)}${i+1}" t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
  }).join("") + "</row>").join("");
  return zipSync({
    "[Content_Types].xml": strToU8(`<Types xmlns="${base}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="${type}worksheet+xml"/></Types>`),
    "_rels/.rels": relationships("officeDocument", "xl/workbook.xml"),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${sheet}" xmlns:r="${rel}"><sheets><sheet name="测试用例" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": relationships("worksheet", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": strToU8(`<worksheet xmlns="${sheet}"><sheetData>${cells}</sheetData></worksheet>`),
  });
}
