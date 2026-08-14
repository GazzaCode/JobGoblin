from pathlib import Path
from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT, WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs" / "Job-Radar-Project-Guide.docx"

# compact_reference_guide preset
FONT = "Calibri"
INK = RGBColor(25, 40, 55)
BLUE = RGBColor(46, 116, 181)
DARK_BLUE = RGBColor(31, 77, 120)
MUTED = RGBColor(95, 107, 118)
PALE_BLUE = "E8EEF5"
PALE_GRAY = "F2F4F7"
CODE_FILL = "F4F6F9"
CONTENT_DXA = 9360
TABLE_INDENT_DXA = 120


def set_font(run, size=11, bold=False, italic=False, color=INK, name=FONT):
    run.font.name = name
    props = run._element.get_or_add_rPr()
    props.rFonts.set(qn("w:ascii"), name)
    props.rFonts.set(qn("w:hAnsi"), name)
    run.font.size = Pt(size)
    run.bold = bold
    run.italic = italic
    run.font.color.rgb = color


def shade(element, fill):
    props = element.get_or_add_tcPr() if hasattr(element, "get_or_add_tcPr") else element.get_or_add_pPr()
    node = props.find(qn("w:shd"))
    if node is None:
        node = OxmlElement("w:shd")
        props.append(node)
    node.set(qn("w:fill"), fill)


def set_cell_width(cell, width):
    props = cell._tc.get_or_add_tcPr()
    node = props.find(qn("w:tcW"))
    if node is None:
        node = OxmlElement("w:tcW")
        props.append(node)
    node.set(qn("w:w"), str(width))
    node.set(qn("w:type"), "dxa")


def add_numbering_definition(doc, num_format, level_text):
    numbering = doc.part.numbering_part.element
    abstract_ids = [int(node.get(qn("w:abstractNumId"))) for node in numbering.findall(qn("w:abstractNum"))]
    num_ids = [int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))]
    abstract_id = max(abstract_ids, default=0) + 1
    num_id = max(num_ids, default=0) + 1

    abstract = OxmlElement("w:abstractNum")
    abstract.set(qn("w:abstractNumId"), str(abstract_id))
    multi = OxmlElement("w:multiLevelType")
    multi.set(qn("w:val"), "singleLevel")
    abstract.append(multi)
    level = OxmlElement("w:lvl")
    level.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:start"); start.set(qn("w:val"), "1"); level.append(start)
    fmt = OxmlElement("w:numFmt"); fmt.set(qn("w:val"), num_format); level.append(fmt)
    text = OxmlElement("w:lvlText"); text.set(qn("w:val"), level_text); level.append(text)
    justify = OxmlElement("w:lvlJc"); justify.set(qn("w:val"), "left"); level.append(justify)
    ppr = OxmlElement("w:pPr")
    tabs = OxmlElement("w:tabs")
    tab = OxmlElement("w:tab"); tab.set(qn("w:val"), "num"); tab.set(qn("w:pos"), "540"); tabs.append(tab); ppr.append(tabs)
    indent = OxmlElement("w:ind"); indent.set(qn("w:left"), "540"); indent.set(qn("w:hanging"), "270"); ppr.append(indent)
    spacing = OxmlElement("w:spacing"); spacing.set(qn("w:after"), "80"); spacing.set(qn("w:line"), "300"); spacing.set(qn("w:lineRule"), "auto"); ppr.append(spacing)
    level.append(ppr)
    abstract.append(level)
    numbering.append(abstract)
    num = OxmlElement("w:num"); num.set(qn("w:numId"), str(num_id))
    ref = OxmlElement("w:abstractNumId"); ref.set(qn("w:val"), str(abstract_id)); num.append(ref)
    numbering.append(num)
    return num_id


def apply_number(paragraph, num_id):
    props = paragraph._p.get_or_add_pPr()
    num_props = OxmlElement("w:numPr")
    level = OxmlElement("w:ilvl"); level.set(qn("w:val"), "0")
    number = OxmlElement("w:numId"); number.set(qn("w:val"), str(num_id))
    num_props.extend([level, number]); props.append(num_props)
    paragraph.paragraph_format.left_indent = Inches(.375)
    paragraph.paragraph_format.first_line_indent = Inches(-.188)
    paragraph.paragraph_format.space_after = Pt(4)
    paragraph.paragraph_format.line_spacing = 1.25


def restart_numbering(doc, source_num_id):
    numbering = doc.part.numbering_part.element
    source = next(node for node in numbering.findall(qn("w:num")) if int(node.get(qn("w:numId"))) == source_num_id)
    abstract_id = source.find(qn("w:abstractNumId")).get(qn("w:val"))
    new_num_id = max(int(node.get(qn("w:numId"))) for node in numbering.findall(qn("w:num"))) + 1
    num = OxmlElement("w:num"); num.set(qn("w:numId"), str(new_num_id))
    ref = OxmlElement("w:abstractNumId"); ref.set(qn("w:val"), abstract_id); num.append(ref)
    override = OxmlElement("w:lvlOverride"); override.set(qn("w:ilvl"), "0")
    start = OxmlElement("w:startOverride"); start.set(qn("w:val"), "1"); override.append(start); num.append(override)
    numbering.append(num)
    return new_num_id


def add_heading(doc, text, level=1):
    paragraph = doc.add_paragraph(text, style=f"Heading {level}")
    paragraph.paragraph_format.keep_with_next = True
    return paragraph


def add_text(doc, text, bold_lead=None):
    paragraph = doc.add_paragraph()
    if bold_lead and text.startswith(bold_lead):
        set_font(paragraph.add_run(bold_lead), bold=True)
        set_font(paragraph.add_run(text[len(bold_lead):]))
    else:
        set_font(paragraph.add_run(text))
    return paragraph


def add_bullets(doc, values, num_id):
    for value in values:
        paragraph = doc.add_paragraph()
        apply_number(paragraph, num_id)
        set_font(paragraph.add_run(value))


def add_steps(doc, values, num_id):
    num_id = restart_numbering(doc, num_id)
    for value in values:
        paragraph = doc.add_paragraph()
        apply_number(paragraph, num_id)
        set_font(paragraph.add_run(value))


def add_code(doc, text):
    paragraph = doc.add_paragraph()
    paragraph.paragraph_format.left_indent = Inches(.25)
    paragraph.paragraph_format.right_indent = Inches(.25)
    paragraph.paragraph_format.space_before = Pt(4)
    paragraph.paragraph_format.space_after = Pt(8)
    paragraph.paragraph_format.line_spacing = 1.0
    paragraph.paragraph_format.keep_together = True
    shade(paragraph._p, CODE_FILL)
    for index, line in enumerate(text.splitlines()):
        if index:
            paragraph.add_run().add_break()
        set_font(paragraph.add_run(line), size=9, color=RGBColor(35, 45, 55), name="Consolas")
    return paragraph


def set_table_geometry(table, widths):
    props = table._tbl.tblPr
    width = props.find(qn("w:tblW"))
    if width is None:
        width = OxmlElement("w:tblW"); props.append(width)
    width.set(qn("w:w"), str(CONTENT_DXA)); width.set(qn("w:type"), "dxa")
    indent = props.find(qn("w:tblInd"))
    if indent is None:
        indent = OxmlElement("w:tblInd"); props.append(indent)
    indent.set(qn("w:w"), str(TABLE_INDENT_DXA)); indent.set(qn("w:type"), "dxa")
    layout = props.find(qn("w:tblLayout"))
    if layout is None:
        layout = OxmlElement("w:tblLayout"); props.append(layout)
    layout.set(qn("w:type"), "fixed")
    margins = OxmlElement("w:tblCellMar")
    for side, value in (("top", 80), ("start", 120), ("bottom", 80), ("end", 120)):
        node = OxmlElement(f"w:{side}"); node.set(qn("w:w"), str(value)); node.set(qn("w:type"), "dxa"); margins.append(node)
    props.append(margins)
    grid = table._tbl.tblGrid
    for child in list(grid):
        grid.remove(child)
    for item in widths:
        column = OxmlElement("w:gridCol"); column.set(qn("w:w"), str(item)); grid.append(column)


def add_table(doc, headers, rows, widths):
    assert sum(widths) == CONTENT_DXA
    table = doc.add_table(rows=1, cols=len(headers))
    table.alignment = WD_TABLE_ALIGNMENT.LEFT
    table.autofit = False
    table.style = "Table Grid"
    set_table_geometry(table, widths)
    for index, header in enumerate(headers):
        cell = table.rows[0].cells[index]
        set_cell_width(cell, widths[index]); shade(cell._tc, PALE_BLUE)
        set_font(cell.paragraphs[0].add_run(header), size=10, bold=True, color=DARK_BLUE)
    header_props = table.rows[0]._tr.get_or_add_trPr()
    repeat = OxmlElement("w:tblHeader"); repeat.set(qn("w:val"), "true"); header_props.append(repeat)
    for row in rows:
        cells = table.add_row().cells
        for index, value in enumerate(row):
            cells[index].vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.TOP
            set_cell_width(cells[index], widths[index])
            set_font(cells[index].paragraphs[0].add_run(str(value)), size=10)
    for row in table.rows:
        row_props = row._tr.get_or_add_trPr()
        cant_split = OxmlElement("w:cantSplit"); cant_split.set(qn("w:val"), "true"); row_props.append(cant_split)
    following = doc.add_paragraph()
    following.paragraph_format.space_before = Pt(4)
    following.paragraph_format.space_after = Pt(4)
    return table


def page_break(doc):
    doc.add_page_break()


doc = Document()
section = doc.sections[0]
section.page_width = Inches(8.5); section.page_height = Inches(11)
section.top_margin = Inches(1); section.right_margin = Inches(1)
section.bottom_margin = Inches(1); section.left_margin = Inches(1)
section.header_distance = Inches(.492); section.footer_distance = Inches(.492)

normal = doc.styles["Normal"]
normal.font.name = FONT; normal.font.size = Pt(11); normal.font.color.rgb = INK
normal.paragraph_format.space_before = Pt(0); normal.paragraph_format.space_after = Pt(6)
normal.paragraph_format.line_spacing = 1.25
for name, size, colour, before, after in [
    ("Heading 1", 16, BLUE, 18, 10),
    ("Heading 2", 13, BLUE, 14, 7),
    ("Heading 3", 12, DARK_BLUE, 10, 5),
]:
    style = doc.styles[name]
    style.font.name = FONT; style.font.size = Pt(size); style.font.bold = True; style.font.color.rgb = colour
    style.paragraph_format.space_before = Pt(before); style.paragraph_format.space_after = Pt(after)
    style.paragraph_format.keep_with_next = True

bullet_num_id = add_numbering_definition(doc, "bullet", "•")
decimal_num_id = add_numbering_definition(doc, "decimal", "%1.")

# editorial_cover header pattern, with no border rule
header = section.header.paragraphs[0]
header.alignment = WD_ALIGN_PARAGRAPH.LEFT
set_font(header.add_run("JOB RADAR  |  PROJECT LEARNING GUIDE"), size=8.5, bold=True, color=MUTED)
footer = section.footer.paragraphs[0]
footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
set_font(footer.add_run("Angular frontend + Node.js API  |  Perth, Australia"), size=8, color=MUTED)

cover = doc.add_paragraph(); cover.paragraph_format.space_before = Pt(100); cover.alignment = WD_ALIGN_PARAGRAPH.CENTER
set_font(cover.add_run("PROJECT LEARNING GUIDE"), size=10, bold=True, color=BLUE)
title = doc.add_paragraph(); title.alignment = WD_ALIGN_PARAGRAPH.CENTER; title.paragraph_format.space_after = Pt(8)
set_font(title.add_run("Job Radar"), size=30, bold=True, color=DARK_BLUE)
subtitle = doc.add_paragraph(); subtitle.alignment = WD_ALIGN_PARAGRAPH.CENTER; subtitle.paragraph_format.space_after = Pt(26)
set_font(subtitle.add_run("A beginner-friendly walkthrough of the Angular frontend and Node.js backend"), size=14, color=MUTED)
meta = doc.add_paragraph(); meta.alignment = WD_ALIGN_PARAGRAPH.CENTER; meta.paragraph_format.space_after = Pt(70)
set_font(meta.add_run("Architecture, data flow, provider integrations, paging, testing and practical learning exercises"), size=10.5, italic=True, color=MUTED)
stamp = doc.add_paragraph(); stamp.alignment = WD_ALIGN_PARAGRAPH.CENTER
set_font(stamp.add_run("JobRadar  |  August 2026"), size=11, bold=True, color=DARK_BLUE)
page_break(doc)

add_heading(doc, "How to use this guide")
add_text(doc, "This guide explains the project from the outside in. Start with the architecture and repository map, then follow one request from Angular through the API to SQLite and back. Code examples are deliberately small; open the named source file beside the guide to see the complete implementation.")
add_table(doc, ["If you want to learn...", "Read these chapters first"], [
    ("How the whole product fits together", "1, 2 and 9"),
    ("Angular fundamentals", "6, 7 and 8"),
    ("Backend and API design", "3, 4 and 5"),
    ("Job providers and relevance rules", "4 and 5"),
    ("How to run, test and debug it", "10 and 11"),
], [3400, 5960])
add_heading(doc, "The key rule", 2)
add_text(doc, "The frontend and backend are separate applications. Angular owns presentation and browser interaction. Node.js owns business rules, provider access, scheduling and persistence. HTTP and JSON are the only connection between them.")

add_heading(doc, "1. The architecture in one picture")
add_code(doc, "User's browser\n    |\n    v\nAngular frontend  http://localhost:4200\n    |  GET/POST/PATCH/PUT /api/*\n    v\nNode.js backend   http://localhost:4310\n    |\n    +-- job service and scoring\n    +-- provider adapters (Remotive, Jobicy, optional Adzuna)\n    +-- SQLite database\n    +-- application document generation")
doc.add_page_break()
add_heading(doc, "Why this boundary matters", 2)
add_table(doc, ["Angular frontend", "Node.js backend"], [
    ("Renders pages, cards, forms and feedback", "Validates requests and applies business rules"),
    ("Holds temporary screen state in signals", "Persists durable state in SQLite"),
    ("Calls stable /api endpoints", "Calls external providers and normalises their data"),
    ("Never reads the database", "Never decides how a card looks"),
    ("Can be replaced without migrating data", "Can change storage without rewriting the UI"),
], [4680, 4680])
add_text(doc, "Running two development processes is evidence of this separation: stopping Angular does not stop the API, and stopping the API does not remove Angular's compiled source. The development proxy only forwards browser requests; it does not merge the projects.")

add_heading(doc, "2. Repository tour")
add_code(doc, "JobRadar/\n|-- frontend/\n|   |-- src/app/app.component.*       Root screen and interaction state\n|   |-- src/app/core/job-api.service.ts  HTTP boundary\n|   |-- src/app/models.ts             Shared frontend types\n|   |-- angular.json                  Angular workspace configuration\n|   |-- proxy.conf.json               Development-only /api forwarding\n|   `-- package.json                  Frontend dependencies and commands\n|-- backend/\n|   |-- src/server.js                 HTTP routes and composition root\n|   |-- src/jobService.js             Refresh, ranking and paging workflow\n|   |-- src/db.js                     SQLite persistence\n|   |-- src/scoring.js                Eligibility, classification and score\n|   |-- src/providers/                External source adapters\n|   |-- src/applicationDocuments.js   Resume and cover-letter generation\n|   |-- test/                         Node test suite\n|   |-- data/                         Local runtime state (Git-ignored)\n|   `-- package.json                  Backend dependencies and commands\n|-- docs/                             Generated learning guide\n|-- tools/                            Documentation build tooling\n|-- .editorconfig                     Shared editor conventions\n`-- README.md                         Setup and operational reference")
add_heading(doc, "Industry convention: a composition root", 2)
add_text(doc, "backend/src/server.js is the composition root. It creates configuration, storage, providers, the job service and document service, then connects them to HTTP routes. Keeping construction in one place makes dependencies obvious and keeps lower-level modules independent of the web server.")

add_heading(doc, "3. Backend startup and request handling")
add_heading(doc, "Startup sequence", 2)
add_steps(doc, [
    "dotenv loads backend/.env without exposing values to Angular.",
    "loadConfig reads the port, database path and optional Adzuna credentials.",
    "createStore opens SQLite and creates missing tables and indexes.",
    "Previously discussed roles are upserted so important historic opportunities remain visible.",
    "MultiSourceProvider receives Remotive, Jobicy and Adzuna adapters.",
    "createJobService receives storage and providers through dependency injection.",
    "The refresh scheduler starts, then the HTTP server listens on port 4310.",
], decimal_num_id)
add_heading(doc, "A route is a thin transport layer", 2)
add_code(doc, "if (req.method === 'GET' && url.pathname === '/api/jobs') {\n  return json(res, 200, await service.listJobs({\n    offset: url.searchParams.get('offset'),\n    limit: url.searchParams.get('limit')\n  }));\n}")
add_text(doc, "The route translates HTTP input into a service call and translates the service result into JSON. It does not perform ranking or SQL itself. This keeps web concerns separate from domain behaviour and makes jobService.js easy to test without opening a port.")
add_heading(doc, "HTTP methods used", 2)
add_table(doc, ["Method", "Meaning in Job Radar", "Example"], [
    ("GET", "Read data without changing it", "GET /api/jobs"),
    ("POST", "Start an operation or create an output", "POST /api/refresh"),
    ("PUT", "Replace a complete resource", "PUT /api/settings"),
    ("PATCH", "Change one part of a resource", "PATCH /api/jobs/:id/status"),
], [1200, 4260, 3900])

add_heading(doc, "4. Data and business rules")
add_heading(doc, "SQLite tables", 2)
add_table(doc, ["Table", "What it owns"], [
    ("jobs", "Normalised provider data plus the user's saved/applied/dismissed status"),
    ("settings", "Search preferences stored as versioned JSON"),
    ("refresh_runs", "Source refresh timing, counts, success and error details"),
    ("master_resumes", "One reusable source resume and extracted text"),
    ("application_documents", "Generated resume and cover-letter file metadata"),
], [2500, 6860])
add_heading(doc, "Upsert without losing user state", 2)
add_text(doc, "Each provider job is identified by provider plus external_id. A refresh updates title, location, description and other source-owned fields. It deliberately does not replace status. This prevents a new provider fetch from changing an Applied role back to New.")
add_heading(doc, "Eligibility before scoring", 2)
add_text(doc, "shouldIncludeJob first removes unsuitable records. With the current defaults, the title must match a keyword or selected field, the location must allow Australia or a worldwide/APAC applicant, and disabled role categories are excluded. Previously discussed jobs bypass feed filters so important historic roles are never lost.")
add_heading(doc, "Scoring after eligibility", 2)
add_bullets(doc, [
    "Previously discussed jobs receive a large priority boost.",
    "Perth, Western Australia and configured Australian locations receive the strongest normal ranking boost.",
    "Selected technical fields and title keywords add transparent points.",
    "Contract roles receive a boost when high-day-rate work is preferred.",
    "Remote preference adds points but does not override geographic eligibility.",
    "Every point change produces a human-readable reason shown on the job card.",
], bullet_num_id)
add_text(doc, "The internal score can exceed 100 because it is a ranking value. Angular caps the displayed match percentage at 100 while preserving the full reason list. Ranking decides order; the UI percentage remains understandable.")

add_heading(doc, "5. Job provider architecture")
add_heading(doc, "The normalised job shape", 2)
add_code(doc, "{\n  externalId, title, company, location, remote,\n  roleType, salaryMin, salaryMax, salaryText,\n  publishedAt, url, description, raw\n}")
add_text(doc, "Every provider adapter converts its external field names into this shape. The database and Angular therefore do not need to know that Jobicy calls a title jobTitle while Adzuna calls it title.")
add_heading(doc, "Connected and prepared sources", 2)
add_table(doc, ["Source", "Status", "Reason"], [
    ("Remotive", "Connected", "Legitimate public remote-jobs feed"),
    ("Jobicy", "Connected", "Public APAC and global remote-jobs endpoint"),
    ("Adzuna Australia", "Ready", "Requires app ID and key in backend/.env"),
    ("SEEK", "Access shown", "No public programmatic job-search API"),
    ("Indeed", "Access shown", "Supported integration requires partner access"),
    ("Upwork", "Access shown", "Approved OAuth application required"),
], [2200, 1800, 5360])
add_heading(doc, "Failure isolation", 2)
add_text(doc, "MultiSourceProvider uses Promise.allSettled. If Jobicy is temporarily unavailable but Remotive succeeds, the refresh still stores Remotive jobs and records the failed source. The interface reports source status instead of hiding the problem or returning an empty list.")
add_heading(doc, "Why the backend owns refresh", 2)
add_text(doc, "Provider calls are scheduled on the server, with a minimum interval of 60 minutes. This centralises credentials, rate-limit behaviour, deduplication and error reporting. A browser tab can close without stopping future refreshes, and multiple tabs do not multiply provider traffic.")

add_heading(doc, "6. The API contract and pagination")
add_table(doc, ["Endpoint", "Main response"], [
    ("GET /api/health", "Service name, status and timestamp"),
    ("GET /api/dashboard", "Applications, settings, providers, refresh state and master resume"),
    ("GET /api/jobs", "A ranked page of job items plus pagination metadata"),
    ("POST /api/refresh", "Fetched/new counts and per-source results"),
    ("GET/PUT /api/settings", "Current or saved Preferences object"),
    ("PATCH /api/jobs/:id/status", "Confirmation that status was persisted"),
    ("POST /api/jobs/:id/application-package", "Generated document metadata"),
], [3800, 5560])
add_heading(doc, "The paged jobs response", 2)
add_code(doc, '{\n  "items": [ /* 12 Job objects */ ],\n  "pagination": {\n    "offset": 0,\n    "limit": 12,\n    "total": 17,\n    "hasMore": true\n  }\n}')
add_text(doc, "The browser requests a small first page. Clicking Load more sends the next offset, appends the returned items and replaces the pagination metadata. The API caps page size at 100 to protect the service from accidental oversized responses.")
add_heading(doc, "Why offset and limit", 2)
add_bullets(doc, [
    "offset says how many matching jobs to skip.",
    "limit says the maximum number to return.",
    "total lets Angular display '12 of 17'.",
    "hasMore decides whether the Load more button remains visible.",
], bullet_num_id)

add_heading(doc, "7. Angular bootstrapping and services")
add_heading(doc, "Standalone Angular", 2)
add_text(doc, "frontend/src/main.ts calls bootstrapApplication(AppComponent) and registers provideHttpClient. This project uses Angular's standalone style, so there is no AppModule. Standalone components list their own imports, which keeps small applications direct and explicit.")
add_code(doc, "bootstrapApplication(AppComponent, {\n  providers: [provideHttpClient()]\n});")
add_heading(doc, "Dependency injection", 2)
add_code(doc, "private readonly api = inject(JobApiService);")
add_text(doc, "AppComponent asks Angular's injector for JobApiService. The component does not construct HttpClient or know proxy details. This makes HTTP behaviour reusable and keeps the UI class focused on interaction state.")
add_heading(doc, "JobApiService is the frontend boundary", 2)
add_code(doc, "jobs(offset = 0, limit = 12) {\n  const params = new HttpParams().set('offset', offset).set('limit', limit);\n  return firstValueFrom(this.http.get<JobPage>('/api/jobs', { params }));\n}")
add_text(doc, "The service returns typed promises to the component. If the backend URL or authentication changes later, one service changes instead of every component.")
add_heading(doc, "TypeScript models", 2)
add_text(doc, "models.ts describes Job, Preferences, Dashboard, JobSource and JobPage. Interfaces disappear at runtime; their value is compile-time feedback. If a template asks for a property that is not in Job, the Angular production build reports it before the user sees a broken screen.")

add_heading(doc, "8. Signals, computed state and templates")
add_heading(doc, "Signals", 2)
add_code(doc, "readonly feedJobs = signal<Job[]>([]);\nreadonly loadingMore = signal(false);\nreadonly query = signal('');")
add_text(doc, "A signal holds reactive state. Read it by calling it, replace it with set(), and derive a new value with computed(). When a template reads a signal, Angular tracks the dependency and refreshes affected DOM when it changes.")
add_heading(doc, "Computed state", 2)
add_code(doc, "readonly searchedJobs = computed(() => {\n  const q = this.query().toLowerCase().trim();\n  return this.feedJobs().filter(job =>\n    `${job.title} ${job.company}`.toLowerCase().includes(q)\n  );\n});")
add_text(doc, "Computed values should be derived rather than manually synchronised. The source of truth is feedJobs plus query; searchedJobs is recalculated only when one of those dependencies changes.")
add_heading(doc, "Template syntax used", 2)
add_table(doc, ["Syntax", "Purpose", "Example"], [
    ("@if", "Conditionally creates DOM", "@if (loading()) { ... }"),
    ("@for", "Repeats DOM for a collection", "@for (job of searchedJobs(); track job.id)"),
    ("[property]", "Binds a TypeScript value", "[disabled]=\"loadingMore()\""),
    ("(event)", "Calls code for an event", "(click)=\"loadJobs()\""),
    ("[(ngModel)]", "Two-way form binding", "[(ngModel)]=\"settings.remotePreference\""),
    ("{{ value }}", "Renders escaped text", "{{ job.title }}"),
], [1500, 3300, 4560])
add_heading(doc, "Optimistic updates", 2)
add_text(doc, "Changing a job status updates the in-memory Job immediately, then calls the API. If the request fails, the old status is restored and the error banner is shown. This pattern makes the UI feel quick without silently losing server errors.")

add_heading(doc, "9. One complete request lifecycle")
add_steps(doc, [
    "The user opens Job Search. Angular already holds the first page in feedJobs.",
    "The user clicks Load more jobs.",
    "AppComponent calls JobApiService.jobs with offset equal to the number already loaded.",
    "HttpClient sends GET /api/jobs?offset=12&limit=12.",
    "The Angular development proxy forwards /api to localhost:4310.",
    "server.js parses the query and calls jobService.listJobs.",
    "jobService loads preferences and jobs, applies eligibility, scoring and ordering.",
    "The service slices the ranked array and returns items plus pagination metadata.",
    "Node serialises the result as JSON.",
    "Angular appends items to feedJobs; computed state updates; @for renders the new cards.",
], decimal_num_id)
add_heading(doc, "The proxy is not the backend", 2)
add_text(doc, "proxy.conf.json is a development convenience. The browser sends a same-origin /api request to port 4200; Angular's dev server forwards it to port 4310. The backend remains its own process and repository area. In a deployed system, a reverse proxy or hosting platform would provide an equivalent route.")

add_heading(doc, "10. Settings and application documents")
add_heading(doc, "Search preferences", 2)
add_bullets(doc, [
    "Keywords provide precise title terms such as .NET, C#, MAUI and integration.",
    "Main job fields provide broader curated term groups such as Software Engineering and DevOps.",
    "Preferred locations currently prioritise Perth, Western Australia and eligible Australian roles.",
    "Remote preference ranks remote work but does not make overseas-only jobs eligible.",
    "Contract and freelance switches control inclusion; contract preference adds ranking points.",
    "Refresh interval is clamped between 60 and 1440 minutes by the backend, not trusted from HTML alone.",
], bullet_num_id)
add_heading(doc, "Master resume workflow", 2)
add_steps(doc, [
    "Upload or paste a complete master resume in Settings.",
    "The backend extracts text and stores the source file under backend/data.",
    "Open an application and request a tailored package.",
    "The backend creates a tailored PDF resume and DOCX cover letter using only master-resume evidence.",
    "Document metadata is attached to the job record and download endpoints stream the files.",
], decimal_num_id)
add_text(doc, "The frontend never receives a server file path. It receives a downloadUrl, which preserves the API boundary and avoids leaking internal filesystem details.")

add_heading(doc, "11. Running, testing and debugging")
add_heading(doc, "Start both applications", 2)
add_code(doc, "# Terminal 1\ncd D:\\Dev\\JobRadar\\backend\nnpm install\nnpm run dev\n\n# Terminal 2\ncd D:\\Dev\\JobRadar\\frontend\nnpm install\nnpm start")
add_heading(doc, "Backend configuration", 2)
add_code(doc, "PORT=4310\nDATABASE_PATH=./data/jobs.db\nADZUNA_APP_ID=\nADZUNA_APP_KEY=")
add_text(doc, "Copy backend/.env.example to backend/.env. Leave Adzuna values blank for the two public sources, or add credentials from Adzuna's developer portal. Never place provider secrets in frontend/src because browser bundles are public.")
add_heading(doc, "Quality commands", 2)
add_code(doc, "cd D:\\Dev\\JobRadar\\backend\nnpm run check\nnpm test\n\ncd D:\\Dev\\JobRadar\\frontend\nnpm run check")
add_heading(doc, "What the tests protect", 2)
add_table(doc, ["Area", "Regression prevented"], [
    ("Refresh concurrency", "Two first loads do not duplicate provider calls"),
    ("Provider isolation", "One failed source does not discard healthy results"),
    ("Pagination", "Pages have stable sizes, totals and hasMore"),
    ("Scoring", "Location, field, keyword and contract preferences stay transparent"),
    ("Eligibility", "Office-assistance and overseas-only noise stays out"),
    ("Documents", "Generated PDF and DOCX files are valid and job-specific"),
    ("Angular build", "Templates and TypeScript compile for production"),
], [2700, 6660])
add_heading(doc, "Debug from the boundary inward", 2)
add_steps(doc, [
    "Confirm Angular is listening on port 4200 and the API on 4310.",
    "Open GET /api/health to confirm the backend responds.",
    "Inspect GET /api/jobs to decide whether the issue is data or presentation.",
    "Check backend/data/api.stderr.log for provider or route errors.",
    "Check the browser console for Angular runtime errors.",
    "Run the relevant automated tests before editing unrelated layers.",
], decimal_num_id)

doc.add_page_break()
add_heading(doc, "12. Angular learning exercises")
add_text(doc, "Complete these in order. Each exercise changes one idea at a time and gives you a concrete way to verify it.")
add_table(doc, ["Exercise", "Concept", "Proof"], [
    ("Add a provider filter", "Signals and computed state", "Only selected source cards remain"),
    ("Extract JobCardComponent", "Inputs, outputs and standalone components", "Search page behaviour is unchanged"),
    ("Add a loading skeleton", "Conditional templates", "Cards reserve space during API wait"),
    ("Debounce server search", "RxJS and HTTP parameters", "Typing does not send one call per key"),
    ("Add Angular Router", "Routes and page components", "Jobs and Settings have stable URLs"),
    ("Add component tests", "TestBed and DOM assertions", "Status failure restores old value"),
], [3100, 3400, 2860])
add_heading(doc, "Recommended next refactor", 2)
add_code(doc, "frontend/src/app/\n|-- core/job-api.service.ts\n|-- models/\n|-- features/applications/\n|-- features/job-search/\n|-- features/settings/\n|-- shared/job-card/\n`-- app.routes.ts")
add_text(doc, "The current JobApiService is already extracted. Page components and Router are the next sensible step when each page gains independent behaviour or needs a shareable URL. Do not create folders merely to imitate a large enterprise repository; introduce structure when it improves ownership and testing.")

doc.add_page_break()
add_heading(doc, "13. Glossary and mental model")
add_table(doc, ["Term", "Plain-English meaning"], [
    ("Component", "TypeScript behaviour plus an HTML template and styles"),
    ("Signal", "A reactive value Angular can track"),
    ("Computed", "A cached value derived from signals"),
    ("Service", "Reusable behaviour supplied through dependency injection"),
    ("Interface", "A compile-time description of an object's shape"),
    ("API endpoint", "An HTTP address that accepts a defined request and response"),
    ("Provider adapter", "A translator from an external API into Job Radar's job shape"),
    ("Upsert", "Insert a new record or update the existing matching record"),
    ("Pagination", "Return a manageable slice instead of the entire result set"),
    ("Optimistic update", "Update the screen first, then roll back if the API fails"),
], [2500, 6860])
add_heading(doc, "Where should I look?", 2)
add_table(doc, ["Question", "Start here"], [
    ("Why is this job present or absent?", "backend/src/scoring.js"),
    ("Why is this job ordered here?", "backend/src/jobService.js and scoring.js"),
    ("How is provider data translated?", "backend/src/providers/"),
    ("How is state saved?", "backend/src/db.js"),
    ("What can Angular request?", "backend/src/server.js and frontend models.ts"),
    ("How does the screen react?", "frontend/src/app/app.component.ts"),
    ("Where are HTTP calls made?", "frontend/src/app/core/job-api.service.ts"),
], [4100, 5260])
add_text(doc, "Keep one sentence in mind: Angular presents and interacts; Node decides and persists; HTTP connects them. If a future change respects that boundary, the project will remain understandable as it grows.")

OUT.parent.mkdir(parents=True, exist_ok=True)
doc.save(OUT)
print(OUT)
