import type { SubjectOutcome } from "@shikkhadesk/shared";
import { escapeHtml as e } from "./pdf-renderer.service.js";

/**
 * Official-document templates (server-side PDF). Every interpolated value goes through `e()`.
 * Formatting mirrors @shikkhadesk/locale: Bangla digits in BN prose, lakh grouping, ৳ minor units.
 */
export type PdfLang = "en" | "bn";

const BN_DIGITS = "০১২৩৪৫৬৭৮৯";
export function fmt(lang: PdfLang) {
  const digits = (s: string) => (lang === "bn" ? s.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]!) : s);
  const number = (v: number | string | null | undefined, fraction?: number) => {
    if (v == null || v === "") return "";
    const n = typeof v === "string" ? Number(v) : v;
    if (!Number.isFinite(n)) return digits(String(v));
    return digits(new Intl.NumberFormat("en-IN", fraction == null ? { maximumFractionDigits: 2 } : { minimumFractionDigits: fraction, maximumFractionDigits: fraction }).format(n));
  };
  /** Minor units (paisa) as a string/bigint — never through floats. */
  const money = (minor: string | number | bigint | null | undefined) => {
    if (minor == null || minor === "") return "";
    const big = BigInt(minor);
    const neg = big < 0n;
    const abs = neg ? -big : big;
    const major = new Intl.NumberFormat("en-IN").format(abs / 100n);
    return `${neg ? "−" : ""}৳${digits(`${major}.${(abs % 100n).toString().padStart(2, "0")}`)}`;
  };
  const date = (iso: string | Date | null | undefined) => {
    if (!iso) return "";
    const d = typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : new Date(iso);
    return new Intl.DateTimeFormat(lang === "bn" ? "bn-BD" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: typeof iso === "string" && iso.length === 10 ? "UTC" : "Asia/Dhaka" }).format(d);
  };
  return { digits, number, money, date };
}

const L = {
  en: {
    transcript: "Academic Transcript", markSheet: "Mark sheet", student: "Student", studentId: "Student ID", cls: "Class", section: "Section", roll: "Roll",
    year: "Academic year", dob: "Date of birth", guardian: "Guardian", exam: "Examination", subject: "Subject", components: "Assessment",
    marks: "Marks", percent: "%", grade: "Grade", gp: "GP", total: "Total", gpa: "GPA", result: "Result", position: "Position",
    pass: "PASSED", fail: "FAILED", absent: "Absent", optional: "4th subject", gradingScale: "Grading scale", published: "Published",
    notPublished: "NOT PUBLISHED — internal copy, not valid as a result", classTeacher: "Class teacher", principal: "Principal / Head",
    receipt: "Money Receipt", receiptNo: "Receipt no.", paymentNo: "Payment no.", date: "Date", method: "Payment method", reference: "Reference",
    description: "Description", invoice: "Invoice", amount: "Amount", received: "Amount received", payer: "Paid by", collectedBy: "Received by",
    verify: "Verify this receipt", reversed: "REVERSED — this payment was reversed and this receipt is void", eiin: "EIIN", revised: "Revised",
    generated: "Generated", rows: "rows", totals: "Totals", reportFor: "Report", advance: "Advance / unallocated",
  },
  bn: {
    transcript: "একাডেমিক ট্রান্সক্রিপ্ট", markSheet: "নম্বরপত্র", student: "শিক্ষার্থী", studentId: "শিক্ষার্থী আইডি", cls: "শ্রেণি", section: "শাখা", roll: "রোল",
    year: "শিক্ষাবর্ষ", dob: "জন্ম তারিখ", guardian: "অভিভাবক", exam: "পরীক্ষা", subject: "বিষয়", components: "মূল্যায়ন",
    marks: "নম্বর", percent: "%", grade: "গ্রেড", gp: "জিপি", total: "মোট", gpa: "জিপিএ", result: "ফলাফল", position: "মেধাক্রম",
    pass: "উত্তীর্ণ", fail: "অনুত্তীর্ণ", absent: "অনুপস্থিত", optional: "৪র্থ বিষয়", gradingScale: "গ্রেডিং স্কেল", published: "প্রকাশিত",
    notPublished: "অপ্রকাশিত — অভ্যন্তরীণ কপি, ফলাফল হিসেবে বৈধ নয়", classTeacher: "শ্রেণি শিক্ষক", principal: "প্রধান শিক্ষক / অধ্যক্ষ",
    receipt: "টাকা প্রাপ্তির রসিদ", receiptNo: "রসিদ নং", paymentNo: "পেমেন্ট নং", date: "তারিখ", method: "পরিশোধের মাধ্যম", reference: "রেফারেন্স",
    description: "বিবরণ", invoice: "ইনভয়েস", amount: "পরিমাণ", received: "প্রাপ্ত টাকা", payer: "পরিশোধকারী", collectedBy: "গ্রহণকারী",
    verify: "রসিদটি যাচাই করুন", reversed: "বাতিল — এই পেমেন্ট ফেরত/বাতিল করা হয়েছে, রসিদটি অকার্যকর", eiin: "EIIN", revised: "সংশোধিত",
    generated: "প্রস্তুত", rows: "সারি", totals: "মোট", reportFor: "রিপোর্ট", advance: "অগ্রিম / অবণ্টিত",
  },
} as const;
export const labels = (lang: PdfLang) => L[lang];

const METHOD: Record<string, { en: string; bn: string }> = {
  CASH: { en: "Cash", bn: "নগদ" }, BANK_TRANSFER: { en: "Bank transfer", bn: "ব্যাংক ট্রান্সফার" }, MOBILE_BANKING: { en: "Mobile banking", bn: "মোবাইল ব্যাংকিং" },
  ONLINE_GATEWAY: { en: "Online payment", bn: "অনলাইন পেমেন্ট" }, CHEQUE: { en: "Cheque", bn: "চেক" },
};

export const BASE_CSS = `
  @page { size: A4; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: "Noto Sans", "Noto Sans Bengali", sans-serif; font-size: 10.5px; color: #111827; line-height: 1.45; }
  .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .r { text-align: right; } .c { text-align: center; }
  .muted { color: #6b7280; }
  .doc + .doc { break-before: page; }
  header.brand { display: flex; align-items: center; gap: 12px; border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 12px; }
  header.brand img, header.brand .mono { width: 52px; height: 52px; object-fit: contain; }
  header.brand .mono { border-radius: 10px; background: #0f766e; color: #fff; font-weight: 700; font-size: 20px; display: flex; align-items: center; justify-content: center; }
  header.brand h1 { font-size: 16px; margin: 0; } header.brand p { margin: 1px 0 0; color: #4b5563; font-size: 9.5px; }
  h2.title { text-align: center; font-size: 14px; letter-spacing: .04em; text-transform: uppercase; margin: 4px 0 10px; }
  .banner { border: 1.5px dashed #b45309; background: #fffbeb; color: #92400e; text-align: center; font-weight: 700; padding: 5px; margin: 0 0 10px; border-radius: 4px; }
  .banner.void { border-color: #b91c1c; background: #fef2f2; color: #991b1b; }
  dl.grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 16px; margin: 0 0 12px; }
  dl.grid div { display: flex; gap: 6px; } dl.grid dt { color: #6b7280; } dl.grid dd { margin: 0; font-weight: 700; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #d1d5db; padding: 4px 6px; vertical-align: top; }
  thead th { background: #f3f4f6; font-size: 9.5px; text-align: left; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  tfoot td { font-weight: 700; background: #f9fafb; }
  .fail { color: #b91c1c; font-weight: 700; } .ok { color: #047857; font-weight: 700; }
  .summary { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; margin: 12px 0; }
  .summary div { border: 1px solid #d1d5db; border-radius: 6px; padding: 6px; text-align: center; }
  .summary b { display: block; font-size: 15px; } .summary span { font-size: 9px; color: #6b7280; }
  .bands { font-size: 9px; color: #374151; } .bands span { display: inline-block; margin-right: 10px; }
  .sign { display: flex; justify-content: space-between; margin-top: 44px; }
  .sign div { width: 30%; border-top: 1px solid #6b7280; text-align: center; padding-top: 3px; color: #4b5563; font-size: 9.5px; }
  .comp { font-size: 9px; color: #4b5563; }
`;

export interface InstitutionHeader {
  name: string; nameBn: string | null; eiin?: string | null; addressLine?: string | null; district?: string | null; phone?: string | null; email?: string | null;
}

export function brandHeader(inst: InstitutionHeader, lang: PdfLang, logo: string | null) {
  const name = lang === "bn" && inst.nameBn ? inst.nameBn : inst.name;
  const sub = [inst.addressLine, inst.district].filter(Boolean).join(", ");
  const contact = [inst.eiin ? `${labels(lang).eiin}: ${inst.eiin}` : null, inst.phone, inst.email].filter(Boolean).join(" · ");
  const mark = logo ? `<img src="${e(logo)}" alt="">` : `<div class="mono">${e(name.trim().charAt(0).toUpperCase())}</div>`;
  return `<header class="brand">${mark}<div><h1>${e(name)}</h1>${lang === "bn" && inst.nameBn ? `<p>${e(inst.name)}</p>` : ""}${sub ? `<p>${e(sub)}</p>` : ""}${contact ? `<p>${e(contact)}</p>` : ""}</div></header>`;
}

const local = (lang: PdfLang, x: { name: string; nameBn?: string | null } | null | undefined) => (x ? (lang === "bn" && x.nameBn ? x.nameBn : x.name) : "");

// ── Transcript / mark sheet (FR-060, FR-077) ─────────────────────────────────────
export interface TranscriptDoc {
  institution: InstitutionHeader;
  subjectNames: Record<string, { name: string; nameBn: string | null }>;
  componentNames: Record<string, string>;
  student: { fullName: string; fullNameBn: string | null; studentNo: string; dateOfBirth: string | null; guardianName: string | null };
  transcripts: {
    gpa: number; letter: string; isPass: boolean; rank: number | null; totalObtained: number; totalFull: number; percentage: number; revision: number;
    status: string; publishedAt: Date | string | null;
    exam: { name: string; nameBn: string | null; startDate: string; endDate: string };
    class: { name: string; nameBn: string | null }; section: { name: string; nameBn: string | null }; rollNo: number | null; academicYear: string;
    subjects: unknown;
    grading: { scale: string; version: number; maxGradePoint: number; bands: { letter: string; minPercent: number; gradePoint: number; isPass: boolean }[] };
  }[];
}

export function transcriptHtml(d: TranscriptDoc, lang: PdfLang, logo: string | null) {
  const t = labels(lang);
  const f = fmt(lang);
  return d.transcripts
    .map((tr) => {
      const subjects = tr.subjects as SubjectOutcome[];
      const rows = subjects
        .map((s) => {
          const name = d.subjectNames[s.subjectId] ? local(lang, d.subjectNames[s.subjectId]) : s.name;
          const comps = s.components
            .map((c) => `${e(d.componentNames[c.id] ?? c.code)} ${c.isAbsent ? e(t.absent) : `${f.number(c.value)}/${f.number(c.maxMarks)}`}${c.failed ? " ✗" : ""}`)
            .join(" · ");
          return `<tr>
            <td>${e(name)}${s.isOptional ? ` <span class="muted">(${e(t.optional)})</span>` : ""}</td>
            <td class="comp">${comps}</td>
            <td class="r num">${s.absent ? e(t.absent) : `${f.number(s.obtained)}/${f.number(s.full)}`}</td>
            <td class="r num">${f.number(s.percent, 2)}</td>
            <td class="c ${s.isPass ? "" : "fail"}">${e(s.letter)}</td>
            <td class="r num">${f.number(s.gradePoint, 2)}</td>
          </tr>`;
        })
        .join("");
      const bands = tr.grading.bands.map((b) => `<span>${e(b.letter)} ≥ ${f.number(b.minPercent)}% → ${f.number(b.gradePoint, 2)}</span>`).join("");
      return `<section class="doc">
        ${brandHeader(d.institution, lang, logo)}
        <h2 class="title">${e(t.transcript)} · ${e(t.markSheet)}</h2>
        ${tr.status !== "PUBLISHED" ? `<p class="banner">${e(t.notPublished)}</p>` : ""}
        <dl class="grid">
          <div><dt>${e(t.student)}</dt><dd>${e(lang === "bn" && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName)}</dd></div>
          <div><dt>${e(t.studentId)}</dt><dd>${e(d.student.studentNo)}</dd></div>
          <div><dt>${e(t.dob)}</dt><dd>${e(f.date(d.student.dateOfBirth))}</dd></div>
          <div><dt>${e(t.exam)}</dt><dd>${e(local(lang, tr.exam))}</dd></div>
          <div><dt>${e(t.year)}</dt><dd>${e(f.digits(tr.academicYear))}</dd></div>
          <div><dt>${e(t.cls)}</dt><dd>${e(local(lang, tr.class))} · ${e(local(lang, tr.section))}</dd></div>
          <div><dt>${e(t.roll)}</dt><dd>${tr.rollNo == null ? "—" : f.number(tr.rollNo)}</dd></div>
          <div><dt>${e(t.guardian)}</dt><dd>${e(d.student.guardianName ?? "—")}</dd></div>
          <div><dt>${e(t.published)}</dt><dd>${tr.publishedAt ? e(f.date(tr.publishedAt)) : "—"}${tr.revision > 0 ? ` (${e(t.revised)} ${f.number(tr.revision)})` : ""}</dd></div>
        </dl>
        <table>
          <thead><tr><th>${e(t.subject)}</th><th>${e(t.components)}</th><th class="r">${e(t.marks)}</th><th class="r">${e(t.percent)}</th><th class="c">${e(t.grade)}</th><th class="r">${e(t.gp)}</th></tr></thead>
          <tbody>${rows}</tbody>
          <tfoot><tr><td colspan="2">${e(t.total)}</td><td class="r num">${f.number(tr.totalObtained)}/${f.number(tr.totalFull)}</td><td class="r num">${f.number(tr.percentage, 2)}</td><td class="c">${e(tr.letter)}</td><td class="r num">${f.number(tr.gpa, 2)}</td></tr></tfoot>
        </table>
        <div class="summary">
          <div><b class="num">${f.number(tr.gpa, 2)}</b><span>${e(t.gpa)} / ${f.number(tr.grading.maxGradePoint, 2)}</span></div>
          <div><b>${e(tr.letter)}</b><span>${e(t.grade)}</span></div>
          <div><b class="num">${f.number(tr.percentage, 2)}%</b><span>${e(t.percent)}</span></div>
          <div><b class="num">${f.number(tr.totalObtained)}</b><span>${e(t.total)}</span></div>
          <div><b class="${tr.isPass ? "ok" : "fail"}">${e(tr.isPass ? t.pass : t.fail)}</b><span>${e(t.result)}</span></div>
          <div><b class="num">${tr.rank == null ? "—" : f.number(tr.rank)}</b><span>${e(t.position)}</span></div>
        </div>
        <p class="bands"><b>${e(t.gradingScale)}:</b> ${e(tr.grading.scale)} v${f.number(tr.grading.version)} — ${bands}</p>
        <div class="sign"><div>${e(t.classTeacher)}</div><div>${e(t.principal)}</div></div>
      </section>`;
    })
    .join("");
}

// ── Money receipt (FR-066) ───────────────────────────────────────────────────────
export interface ReceiptDoc {
  number: string; method: string; status: string; amountMinor: string; receivedOn: string; reference: string | null; payerName: string | null;
  institution: InstitutionHeader;
  student: { fullName: string; fullNameBn: string | null; studentNo: string; enrollment: { rollNo: number | null; class: { name: string; nameBn: string | null }; section: { name: string } } | null };
  allocations: { amountMinor: string; reversalId: string | null; invoice: { number: string }; invoiceItem: { description: string; feeType: { name: string; nameBn: string | null } | null } }[];
  receipt: { number: string; verificationCode: string; verifyUrl: string; issuedAt: string } | null;
  recordedByName: string | null;
  unallocatedMinor: string;
}

export function receiptHtml(d: ReceiptDoc, lang: PdfLang, logo: string | null, qrSvg: string) {
  const t = labels(lang);
  const f = fmt(lang);
  const lines = d.allocations
    .filter((a) => !a.reversalId)
    .map((a) => `<tr><td>${e(a.invoiceItem.feeType ? local(lang, a.invoiceItem.feeType) : a.invoiceItem.description)}<div class="muted">${e(a.invoiceItem.description)}</div></td><td class="num">${e(a.invoice.number)}</td><td class="r num">${f.money(a.amountMinor)}</td></tr>`)
    .join("");
  const advance = BigInt(d.unallocatedMinor || "0") > 0n ? `<tr><td colspan="2" class="muted">${e(t.advance)}</td><td class="r num">${f.money(d.unallocatedMinor)}</td></tr>` : "";
  const enr = d.student.enrollment;
  return `<section class="doc">
    ${brandHeader(d.institution, lang, logo)}
    <h2 class="title">${e(t.receipt)}</h2>
    ${d.status === "REVERSED" ? `<p class="banner void">${e(t.reversed)}</p>` : ""}
    <dl class="grid">
      <div><dt>${e(t.receiptNo)}</dt><dd>${e(d.receipt?.number ?? "—")}</dd></div>
      <div><dt>${e(t.paymentNo)}</dt><dd>${e(d.number)}</dd></div>
      <div><dt>${e(t.date)}</dt><dd>${e(f.date(d.receivedOn))}</dd></div>
      <div><dt>${e(t.student)}</dt><dd>${e(lang === "bn" && d.student.fullNameBn ? d.student.fullNameBn : d.student.fullName)}</dd></div>
      <div><dt>${e(t.studentId)}</dt><dd>${e(d.student.studentNo)}</dd></div>
      <div><dt>${e(t.cls)}</dt><dd>${enr ? `${e(local(lang, enr.class))} · ${e(enr.section.name)}${enr.rollNo != null ? ` · ${e(t.roll)} ${f.number(enr.rollNo)}` : ""}` : "—"}</dd></div>
      <div><dt>${e(t.method)}</dt><dd>${e(METHOD[d.method]?.[lang] ?? d.method)}</dd></div>
      <div><dt>${e(t.reference)}</dt><dd>${e(d.reference ?? "—")}</dd></div>
      <div><dt>${e(t.payer)}</dt><dd>${e(d.payerName ?? "—")}</dd></div>
    </dl>
    <table>
      <thead><tr><th>${e(t.description)}</th><th>${e(t.invoice)}</th><th class="r">${e(t.amount)}</th></tr></thead>
      <tbody>${lines}${advance}</tbody>
      <tfoot><tr><td colspan="2">${e(t.received)}</td><td class="r num">${f.money(d.amountMinor)}</td></tr></tfoot>
    </table>
    <div style="display:flex;justify-content:space-between;align-items:flex-end;margin-top:18px;gap:16px">
      <div style="display:flex;gap:10px;align-items:center">
        <div style="width:92px;height:92px">${qrSvg}</div>
        <div><b>${e(t.verify)}</b><div class="num">${e(d.receipt?.verifyUrl ?? "")}</div><div class="num muted">${e(d.receipt?.verificationCode ?? "")}</div></div>
      </div>
      <div class="sign" style="margin-top:0;flex:0 0 34%"><div style="width:100%">${e(t.collectedBy)}${d.recordedByName ? `: ${e(d.recordedByName)}` : ""}</div></div>
    </div>
  </section>`;
}

// ── Tabular reports (FR-079 – FR-083) ────────────────────────────────────────────
export interface ReportDoc {
  title: string; titleBn: string;
  columns: { key: string; label: string; labelBn: string; type: string }[];
  rows: Record<string, unknown>[];
  totals: Record<string, unknown> | null;
  subtitle: string;
}

export function reportHtml(d: ReportDoc, lang: PdfLang, inst: InstitutionHeader | null) {
  const t = labels(lang);
  const f = fmt(lang);
  const cell = (type: string, v: unknown) => {
    if (v == null || v === "") return "";
    switch (type) {
      case "money": return f.money(String(v));
      case "number": return f.number(Number(v));
      case "decimal": return typeof v === "number" ? f.number(v) : e(v);
      case "percent": return `${f.number(Number(v), 2)}%`;
      case "date": return e(f.date(String(v)));
      default: return e(v);
    }
  };
  const right = (type: string) => !["text", "date"].includes(type);
  const head = d.columns.map((c) => `<th class="${right(c.type) ? "r" : ""}">${e(lang === "bn" ? c.labelBn : c.label)}</th>`).join("");
  const body = d.rows.map((r) => `<tr>${d.columns.map((c) => `<td class="${right(c.type) ? "r num" : ""}">${cell(c.type, r[c.key])}</td>`).join("")}</tr>`).join("");
  const foot = d.totals ? `<tfoot><tr>${d.columns.map((c, i) => `<td class="${right(c.type) ? "r num" : ""}">${i === 0 ? e(t.totals) : cell(c.type, d.totals![c.key])}</td>`).join("")}</tr></tfoot>` : "";
  return `<section class="doc report">
    ${inst ? brandHeader(inst, lang, null) : ""}
    <h2 class="title" style="text-transform:none">${e(lang === "bn" ? d.titleBn : d.title)}</h2>
    <p class="muted c" style="margin-top:-6px">${e(d.subtitle)} · ${f.number(d.rows.length)} ${e(t.rows)}</p>
    <table style="font-size:${d.columns.length > 12 ? 8 : 9.5}px"><thead><tr>${head}</tr></thead><tbody>${body}</tbody>${foot}</table>
  </section>`;
}
