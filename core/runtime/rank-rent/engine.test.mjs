import { test, expect } from "bun:test";
import { slug, draftPage, draftInventory, renderPreview } from "./engine.mjs";
const fixtures=[
  {
    "country": "PA",
    "category": "Cabañas",
    "title": "Cabañas en Panamá",
    "description": "Guía de cabañas en Panamá: zonas, tipos de alojamiento y criterios para elegir."
  },
  {
    "country": "PA",
    "category": "Cabañas",
    "location": "Boquete",
    "title": "Cabañas en Boquete",
    "description": "Guía de cabañas en Boquete: opciones de alojamiento y aspectos para planificar una estadía."
  }
];
test("normalized category and distinct pilot routes",()=>{expect(slug(" Cabañas ")).toBe("cabanas");const p=draftInventory(fixtures);expect(p.map(x=>x.route)).toEqual(["/panama/cabanas/","/panama/cabanas/boquete/"]);});
test("reject duplicate normalized routes",()=>expect(()=>draftInventory([fixtures[0],{...fixtures[0],category:"cabanas"}])).toThrow());
test("block publication, other countries and invalid categories",()=>{for(const x of [{status:"published"},{country:"CR"},{category:"!!!"}])expect(()=>draftPage({...fixtures[0],...x})).toThrow();});
test("preview is noindex and escaped",()=>{const p=draftPage({...fixtures[0],title:"<script>"});expect(p.rentalStatus).toBe("unassigned");expect(renderPreview(p)).toContain('content="noindex,nofollow"');expect(renderPreview(p)).toContain("&lt;script&gt;");});
