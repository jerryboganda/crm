"""Render and validate the project's consolidated decision packet."""

import argparse
from collections import Counter
from datetime import datetime, timezone
from html import escape
from io import BytesIO
import json
import os
from pathlib import Path
import re
import subprocess
import textwrap

from pypdf import PdfReader, PdfWriter
from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    BaseDocTemplate, Flowable, Frame, Image, KeepTogether, LongTable,
    PageBreak, PageTemplate, Paragraph, Spacer, Table, TableStyle,
)
from reportlab.platypus.tableofcontents import TableOfContents


ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / 'docs'
OUT = ROOT / 'output' / 'pdf' / 'PROJECT_COMPLETION_AND_PENDING_DECISIONS_REPORT.pdf'
REPO = 'https://github.com/jerryboganda/crm'
WIDTH, HEIGHT = A4
MARGIN = 42
COLUMN = WIDTH - 2 * MARGIN
NAVY = colors.HexColor('#102634')
TEAL = colors.HexColor('#126660')
INK = colors.HexColor('#1E303B')
MUTE = colors.HexColor('#4D626C')
LINE = colors.HexColor('#D8E4E4')
LIGHT = colors.HexColor('#F0F6F5')
BLUE = colors.HexColor('#174F77')
GREEN = colors.HexColor('#23674B')
AMBER = colors.HexColor('#774600')
RED = colors.HexColor('#982B3F')
GRAY = colors.HexColor('#525F67')
TRANS = str.maketrans({'—': '-', '–': '-', '‑': '-', '’': "'", '‘': "'", '“': '"', '”': '"', '·': '|', '\xa0': ' '})


def plain(text):
    return str(text).translate(TRANS)


def txt(text):
    return escape(plain(text))


def link(label, href):
    return f'<link href="{escape(href, quote=True)}" color="#175D84">{txt(label)}</link>'


def references(value):
    return ''.join(link(part, '#' + part) if re.fullmatch(r'DEC-\d{3}', part) else txt(part)
                   for part in re.split(r'(DEC-\d{3})', value))


def configure_styles():
    font_root = Path(os.environ.get('WINDIR', 'C:/Windows')) / 'Fonts'
    if (font_root / 'segoeui.ttf').exists():
        for name, file in [('Packet', 'segoeui.ttf'), ('Packet-Bold', 'segoeuib.ttf'), ('Packet-Italic', 'segoeuii.ttf')]:
            pdfmetrics.registerFont(TTFont(name, font_root / file))
        pdfmetrics.registerFontFamily('Packet', normal='Packet', bold='Packet-Bold', italic='Packet-Italic',
                                      boldItalic='Packet-Bold')
        base, bold = 'Packet', 'Packet-Bold'
    else:
        base, bold = 'Helvetica', 'Helvetica-Bold'
    sizes = {
        'body': (10, 15, INK, base, 7),
        'small': (8.3, 12, MUTE, base, 5),
        'compact': (9.2, 12.5, INK, base, 4),
        'cell': (8.1, 11, INK, base, 0),
        'table_head': (8, 11, colors.white, bold, 0),
        'h1': (24, 29, NAVY, bold, 12),
        'h2': (14, 19, TEAL, bold, 7),
        'h3': (10, 14, NAVY, bold, 4),
        'toc': (11, 20, NAVY, base, 0),
        'metric': (23, 28, NAVY, bold, 5),
        'label': (8.4, 11, TEAL, bold, 3),
        'quote': (10, 16, NAVY, bold, 0),
    }
    styles = {}
    for key, (size, leading, color, font, after) in sizes.items():
        styles[key] = ParagraphStyle(key, fontName=font, fontSize=size, leading=leading, textColor=color,
                                     spaceAfter=after, spaceBefore=4 if key in {'h2', 'h3'} else 0,
                                     alignment=TA_LEFT, splitLongWords=True, keepWithNext=key in {'h1', 'h2', 'h3', 'label'})
    return styles


STYLE = configure_styles()


def p(content, style='body', markup=False):
    return Paragraph(content if markup else txt(content), STYLE[style])


def sub(title, value, style='body'):
    return p(f'<b>{txt(title)}</b> {txt(value)}', style, markup=True)


def table(headers, rows, widths, band_headers=(), padding=6):
    t = LongTable([[p(x, 'table_head') for x in headers], *rows], colWidths=widths, repeatRows=1,
                  hAlign='LEFT', splitByRow=1, spaceAfter=12)
    t.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), NAVY), ('ROWBACKGROUNDS', (0, 1), (-1, -1), [colors.white, LIGHT]),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LINEBELOW', (0, 1), (-1, -1), .45, LINE),
        ('LEFTPADDING', (0, 0), (-1, -1), 8), ('RIGHTPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), padding), ('BOTTOMPADDING', (0, 0), (-1, -1), padding),
    ]))
    for index in band_headers:
        r = index + 1
        t.setStyle(TableStyle([
            ('SPAN', (0, r), (-1, r)), ('BACKGROUND', (0, r), (-1, r), colors.HexColor('#DCEBE8')),
            ('NOSPLIT', (0, r), (-1, r + 1)),
        ]))
    return t


class Packet(BaseDocTemplate):
    def __init__(self, path, stamp, has_draft):
        super().__init__(str(path), pagesize=A4, title='Conversation Sales | Project completion and pending decisions',
                         author='Conversation Sales engineering', subject='Evidence, release gates and owner questionnaire')
        self.stamp = stamp
        self.has_draft = has_draft
        body = Frame(MARGIN, 48, COLUMN, HEIGHT - 100, leftPadding=0, rightPadding=0,
                     topPadding=2, bottomPadding=5)
        self.addPageTemplates(PageTemplate('packet', frames=[body], onPage=self.draw_page))

    def draw_page(self, canvas, doc):
        if doc.page == 1:
            canvas.setFillColor(NAVY)
            canvas.rect(0, HEIGHT - 292, WIDTH, 292, stroke=0, fill=1)
            canvas.setFillColor(TEAL)
            canvas.rect(0, HEIGHT - 298, WIDTH, 6, stroke=0, fill=1)
        else:
            canvas.setFont('Helvetica-Bold', 8)
            canvas.setFillColor(TEAL)
            canvas.drawString(MARGIN, HEIGHT - 28, 'CONVERSATION SALES')
            canvas.setFont('Helvetica', 8)
            canvas.setFillColor(MUTE)
            canvas.drawRightString(WIDTH - MARGIN, HEIGHT - 28, 'PROJECT EXECUTION AND DECISIONS')
            canvas.setStrokeColor(LINE)
            canvas.line(MARGIN, HEIGHT - 37, WIDTH - MARGIN, HEIGHT - 37)
        canvas.setStrokeColor(LINE)
        canvas.line(MARGIN, 36, WIDTH - MARGIN, 36)
        canvas.setFont('Helvetica', 8)
        canvas.setFillColor(MUTE)
        canvas.drawString(MARGIN, 24, 'Engineering draft' if self.has_draft else 'Project checkpoint | ' + self.stamp)
        canvas.drawRightString(WIDTH - MARGIN, 24, f'Page {doc.page}')

    def afterFlowable(self, flow):
        if anchor := getattr(flow, 'section_anchor', None):
            self.canv.bookmarkPage(anchor)
            self.canv.addOutlineEntry(flow.getPlainText(), anchor, level=0, closed=False)
            self.notify('TOCEntry', (0, flow.getPlainText(), self.page, anchor))
        elif anchor := getattr(flow, 'detail_anchor', None):
            self.canv.bookmarkPage(anchor)
            if anchor.startswith('DEC-'):
                self.canv.addOutlineEntry(flow.getPlainText(), anchor, level=1, closed=False)


class Cover(Flowable):
    def __init__(self, stamp, commit, draft):
        super().__init__()
        self.width, self.height = COLUMN, 681
        self.stamp, self.commit, self.draft = stamp, commit, draft

    def draw(self):
        c = self.canv
        c.setFont('Helvetica-Bold', 10)
        c.setFillColor(colors.HexColor('#A5DDCC'))
        c.drawString(0, 641, 'CONVERSATION SALES')
        c.setFillColor(colors.white)
        c.setFont(STYLE['h1'].fontName, 38)
        c.drawString(0, 585, 'Project completion')
        c.drawString(0, 533, 'and pending decisions')
        c.setFont(STYLE['body'].fontName, 13)
        c.drawString(0, 479, 'A verified engineering checkpoint and owner response packet')
        c.setFillColor(RED)
        c.setFont('Helvetica-Bold', 11)
        c.drawString(0, 392, 'NOT READY FOR PRODUCTION')
        for y, label, value in [
            (342, 'REPORT TIME', self.stamp),
            (272, 'REPOSITORY', 'jerryboganda/crm'),
            (202, 'ENGINEERING CHECKPOINT', self.commit),
            (132, 'REVIEW', 'Complete the consolidated answer sheet in section 9.'),
        ]:
            c.setFont('Helvetica-Bold', 8)
            c.setFillColor(TEAL)
            c.drawString(0, y + 19, label)
            c.setFillColor(INK)
            c.setFont(STYLE['body'].fontName, 13)
            c.drawString(0, y, value)
        c.linkURL(REPO, (0, 267, 188, 287), relative=1)
        c.setFillColor(MUTE)
        c.setFont('Helvetica', 9)
        c.drawString(0, 45, 'Engineering draft for layout review' if self.draft else 'Keep credentials out of this document and its response.')


class Answer(Flowable):
    def __init__(self, field, tip, width, height=22, options=None, checkbox=False):
        super().__init__()
        self.field, self.tip, self.width, self.height = field, tip, width, height
        self.options, self.checkbox = options, checkbox

    def draw(self):
        form = self.canv.acroForm
        base = dict(name=self.field, tooltip=self.tip, relative=True, x=0, y=1,
                    fillColor=colors.white, borderColor=colors.HexColor('#677F88'), borderWidth=.7,
                    textColor=INK, forceBorder=True)
        if self.checkbox:
            form.checkbox(**base, size=12, fieldFlags='')
        elif self.options:
            form.choice(**base, width=self.width, height=self.height - 3, fontName='Helvetica',
                        fontSize=8, value=self.options[0], options=self.options)
        else:
            form.textfield(**base, width=self.width, height=self.height - 3, fontName='Helvetica',
                           fontSize=8, maxlen=2000 if self.height > 40 else 145,
                           fieldFlags='multiline' if self.height > 28 else '')


class Architecture(Flowable):
    def __init__(self):
        super().__init__()
        self.width, self.height = COLUMN, 104

    def draw(self):
        c = self.canv
        card_width, gap = (self.width - 40) / 3, 20
        nodes = [
            ('Staff browser', 'Today / Inbox / Customers', 'Private files and reports'),
            ('Workspace application', 'Better Auth session', 'Server-side permission check'),
            ('Transaction scope', 'PostgreSQL tenant records', 'Private storage and reminder jobs'),
        ]
        for i, (name, y1, y2) in enumerate(nodes):
            x = i * (card_width + gap)
            c.setFillColor(LIGHT)
            c.setStrokeColor(LINE)
            c.roundRect(x, 20, card_width, 68, 4, stroke=1, fill=1)
            c.setFillColor(NAVY)
            c.setFont(STYLE['h3'].fontName, 10)
            c.drawString(x + 9, 69, name)
            c.setFillColor(MUTE)
            c.setFont(STYLE['cell'].fontName, 8)
            c.drawString(x + 9, 50, y1)
            c.drawString(x + 9, 36, y2)
            if i < 2:
                x += card_width
                c.setStrokeColor(TEAL)
                c.line(x + 3, 54, x + gap - 4, 54)
                c.line(x + gap - 7, 57, x + gap - 4, 54)
                c.line(x + gap - 7, 51, x + gap - 4, 54)
        c.setFont(STYLE['small'].fontName, 8)
        c.setFillColor(MUTE)
        c.drawString(0, 3, 'Local application path | Live transport and production deployment have separate gates.')


def section(story, number, title, intro=None):
    if number != 1:
        story.append(PageBreak())
    mark = p(f'{number:02d}  {title}', 'h1')
    mark.section_anchor = f'sec-{number}'
    story.append(mark)
    if intro:
        story.append(p(intro))


def evidence(row):
    label = row['verification']
    return {'fixture': 'Local fixture evidence', 'pending': 'Evidence pending', 'accepted': 'Final acceptance',
            'provider': 'Provider evidence', 'live': 'Live evidence', 'sandbox': 'Sandbox evidence'}.get(label, label)


def case_body(row):
    text = row['originalText'].replace('\n', ' ')
    m = re.match(r'^\[\s*\]\s+\S+\s+[·-]\s+.+?\([^)]*\)\s*[–—-]\s*', text)
    return text[m.end():] if m else text


def code_point(text, commit):
    path, _, anchor = text.partition('#')
    if (ROOT / path).is_file():
        return link(path, (ROOT / path).as_uri() + ('#' + anchor if anchor else ''))
    return link(text, f'{REPO}/tree/{commit}')


def render(data, manifest, register, output, draft):
    now = datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')
    commit = subprocess.check_output(['git', 'rev-parse', '--short', 'HEAD'], cwd=ROOT, text=True).strip()
    branch = subprocess.check_output(['git', 'branch', '--show-current'], cwd=ROOT, text=True).strip()
    published = data['known_published']
    build = re.search(r'^\*\*Build\*\* `([^`]+)`', (DOCS / 'STATUS.md').read_text(encoding='utf-8-sig'), re.M)
    rows = manifest['entries'][:manifest['acceptanceCount']]
    prose = manifest['entries'][manifest['acceptanceCount']:]
    assert len(rows) == 80 and len({x['id'] for x in rows}) == 80
    register_by_id = {task['id']: task for task in register['tasks']}
    assert set(register_by_id) == {row['id'] for row in rows + prose}
    assert register['acceptanceCount'] == len(rows)
    execution_counts = Counter(register_by_id[row['id']]['status'] for row in rows)
    assert execution_counts == register['counts']
    impl = Counter(x['implementation'] for x in rows)
    accepted = sum(x['verification'] == 'accepted' for x in rows)
    local = sum(x['verification'] == 'fixture' for x in rows)
    remaining = [x for x in rows if x['verification'] != 'accepted']
    decisions = data['decisions']
    decision_ids = [x['id'] for x in decisions]
    access = data['access']
    assert decision_ids == [f'DEC-{i:03d}' for i in range(1, len(decision_ids) + 1)]
    assert len({x[0] for x in access}) == len(access)
    field_names = set()
    story = [Cover(now, f'{branch} / {commit}', draft), PageBreak(), p('Contents', 'h1')]
    toc = TableOfContents()
    toc.levelStyles = [STYLE['toc']]
    story.extend([toc, Spacer(1, 20), p('The answer sheet in section 9 holds the interactive fields. Its IDs match the detailed questions and access actions in sections 7 and 8.')])
    story.append(p(f'{link("Project repository", REPO)}  |  {link("Published checkpoint CI", data["known_ci"])}', 'small', markup=True))
    story.append(PageBreak())

    section(story, 1, 'Executive summary', 'Conversation Sales is a bilingual, multi-tenant conversation-to-sales product for OET education and a distinct retail pilot, with a third blank workspace.')
    cards = [[p(str(value), 'metric'), p(label, 'label')] for value, label in [
        (len(rows), 'ACCEPTANCE CASES'),
        (impl['implemented'], 'IMPLEMENTED CASES'),
        (local, 'LOCAL FIXTURE EVIDENCE'),
        (accepted, 'FINALLY ACCEPTED'),
        (len(decisions), 'OWNER DECISIONS'),
        (len(access), 'EXTERNAL DEPENDENCY GROUPS'),
    ]]
    grid = Table([cards[:3], cards[3:]], colWidths=[COLUMN / 3] * 3, hAlign='LEFT')
    grid.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), LIGHT), ('GRID', (0, 0), (-1, -1), 1, colors.white),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('LEFTPADDING', (0, 0), (-1, -1), 12),
        ('TOPPADDING', (0, 0), (-1, -1), 11), ('BOTTOMPADDING', (0, 0), (-1, -1), 10),
    ]))
    story.extend([grid, Spacer(1, 13),
                  sub('Phase', data['phase']),
                  sub('Repository', f'{branch} at local checkpoint {commit}. Current build {build[1] if build else "recorded in STATUS.md"}. Published baseline {published}.'),
                  sub('Implementation', f"{impl['implemented']} implemented, {impl['partial']} partial and {impl['open']} open across {len(rows)} cases. The brief also contains {len(prose)} cross-cutting entries and {sum(len(x['children']) for x in manifest['entries'])} linked subcases."),
                  sub('Execution queue', f"{execution_counts['PENDING AUTONOMOUS EXECUTION']} cases have more engineering work. {sum(value for key, value in execution_counts.items() if key.startswith('BLOCKED'))} have a blocking dependency and {execution_counts['IMPLEMENTED BUT NOT VERIFIED']} have implementation with final verification pending."),
                  sub('Verification', f"{local} cases have local fixture evidence, {accepted} have final acceptance and {sum(x['verification'] == 'pending' for x in rows)} have verification pending. These counts measure evidence recorded against acceptance cases."),
                  sub('Accomplishments', 'Persistent tenant-scoped storage, restricted roles, signed synthetic payment and refund flow, exact follow-up drill-down and PostgreSQL reminder jobs. Section 3 lists this checkpoint’s additional changes.'),
                  sub('Critical blockers', 'Four blocker classes remain: live Chatwoot and provider round trips, staging security and restore, commercial billing, and the required human pilots. The separate release gate is intentionally closed.'),
                  sub('Owner participation', f'{len(decisions)} decisions, {len(data["approvals"])} scoped approvals and {len(access)} access or external-action items are consolidated in sections 7 to 9.'),
                  sub('Recommended next step', 'Complete the answer sheet to name the non-production host, test assets, data boundaries and accountable owners. Engineering can continue independent work while these dependencies are resolved.')])

    section(story, 2, 'Complete project progress', 'Each module records its original requirement, prior checkpoint, current evidence and the work that remains. A local fixture pass does not approve a pilot or release.')
    for module in data['modules']:
        story.append(KeepTogether([p(module['name'], 'h2'), p(f"Acceptance {module['ids']}", 'small'),
            sub('Required', module['need'], 'compact'), sub('Prior checkpoint', module['previous'], 'compact'),
            sub('Current implementation', module['built'], 'compact'), sub('Current verification', module['evidence'], 'compact'),
            sub('Remaining', module['open'], 'compact'),
            sub('Dependency and responsible party', f"{module['dependency']} {module['owner']}.", 'compact')]))

    section(story, 3, 'Detailed work completed by the AI', 'This section separates local implementation and verification from deployment and external provider acceptance.')
    baseline = [
        ('Initial thin sale checkpoint', '78f0315', 'Built the authenticated synthetic signup-to-sale path, separate tenant records and signed fixture settlement with one credited sale. Published GitHub workflow passed.', ['src/workspace.ts', 'src/merchant.ts', 'tests/sale.spec.ts']),
        ('Database isolation and staff reminders', '93ff9bf', 'Introduced native PostgreSQL role separation, transaction-local RLS, a durable internal scheduler, timezone-aware presets and exact list drill-down. Verified both embedded and native suites.', ['src/postgres.ts', 'src/reminders.ts', 'docs/POSTGRES.md']),
    ]
    for title, sha, detail, paths in [*baseline, *data['new_work']]:
        if sha == '@checkpoint':
            sha = commit
        story.append(KeepTogether([p(title, 'h2'), p(detail), p(txt(f'Checkpoint {sha}') + ' | ' +
                     ' | '.join(code_point(path, sha) for path in paths), 'small', markup=True)]))
    story.extend([p('Architecture and browser evidence', 'h2'), Architecture(), Spacer(1, 9)])
    image = DOCS / 'evidence' / 'demo-desktop.png'
    if image.is_file():
        img = Image(str(image))
        factor = min((COLUMN - 14) / img.imageWidth, 302 / img.imageHeight)
        img.drawWidth, img.drawHeight = img.imageWidth * factor, img.imageHeight * factor
        img.hAlign = 'LEFT'
        story.extend([img, Spacer(1, 7), p('Synthetic desktop rehearsal from the evidence directory. This image establishes the recorded local screen and does not establish live messaging or production deployment.', 'small')])

    section(story, 4, 'Testing and verification', 'Environment and evidence are scoped to each run. No provider, pilot or production result is inferred from the local test suite.')
    check_rows = [
        ('Clean install', 'npm ci and lockfile consistency', 'Windows / Node 26', 'PASSED', 'Verification log. Re-run when dependencies change.'),
        ('Build and types', 'Next.js build and TypeScript', 'Windows / Node 26', 'PASSED', 'Fixture runtime remains separate from production startup.'),
        ('Formatting', 'Prettier rules', 'Local checkout', 'PASSED', 'Format check is distinct from a full application security review.'),
        ('Browser and regression', 'Authenticated sale, refund, reassignment and simultaneous checkout', 'Chromium / embedded and PostgreSQL', 'PASSED', 'Synthetic payments and messages only.'),
        ('Database safety', 'Native non-owner roles, RLS, connection reuse, reminder jobs', 'PostgreSQL 18.7 local', 'PASSED', 'Real provider transactions and production operations remain separate.'),
        ('Migration and restore', 'Fresh native database and fixture archive', 'Local disposable storage', 'PARTIALLY VERIFIED', 'Fixture restore and repeated native migrations passed. End-to-end staging restore and operator recovery remain open.'),
        ('Layout and localization', 'Five widths in LTR and RTL', 'Chromium / local demo', 'PARTIALLY VERIFIED', 'Screen-reader, zoom, slow-network and human usability remain open.'),
        ('Upstream messaging', 'Pinned Chatwoot live two-account smoke', 'Disposable runtime required', 'BLOCKED', 'Contract fixture is evidence for API assumptions only.'),
        ('External services', 'Real channel, merchant and SaaS sandbox callbacks', 'Authorised test assets required', 'NOT EXECUTED', 'Real provider signatures, reconnects, revocation and reconciliation remain open.'),
        ('Acceptance and release', 'Five first-time staff and final release gate', 'Independent QA / pilot owners', 'BLOCKED', 'Release gate exits nonzero by design while mandatory requirements are unaccepted.'),
        ('Deployment readiness', 'Staging deploy, rollback and monitoring/backup drills', 'Approved staging environment required', 'NOT EXECUTED', 'This report does not authorize a deployment.'),
    ]
    if data.get('checks_latest'):
        check_rows = [*data['checks_latest'], *check_rows[6:]]
    check_rows.extend(data['new_checks'])
    palette = {'PASSED': GREEN, 'FAILED': RED, 'BLOCKED': RED, 'PARTIALLY VERIFIED': AMBER, 'NOT EXECUTED': GRAY, 'NOT APPLICABLE': GRAY}
    story.append(table(['Verification', 'Scope and environment', 'Result', 'Evidence / remaining check'],
                       [[p(a, 'cell'), p(f'{b}. {c}', 'cell'),
                         p(f'<font color="{palette[d].hexval()}"><b>{d}</b></font>', 'cell', markup=True),
                         p(e, 'cell')] for a, b, c, d, e in check_rows],
                       [100, 140, 92, COLUMN - 332], padding=3.5))
    story.append(p(f'Full evidence and exact command results are in {code_point("docs/evidence/VERIFICATION.md", commit)}.', 'small', markup=True))

    section(story, 5, 'Technical decisions and assumptions', 'These decisions were made within the existing engineering scope. Commercial, data-disclosure and deployment decisions remain with their owners.')
    for ident, chosen, reason, alt, impact, risk, reversibility in data['tech']:
        story.append(KeepTogether([p(ident, 'h2'), sub('Decision', chosen, 'compact'),
                                   sub('Reason and alternative', f'{reason} {alt}', 'compact'),
                                   sub('Impact', impact, 'compact'), sub('Risk', risk, 'compact'),
                                   sub('Reversibility and confirmation', reversibility, 'compact')]))

    section(story, 6, 'All remaining work', 'The register retains all 80 acceptance IDs. Status describes the case as a whole. Individual automated tests can pass while provider, human or final approval gates remain pending.')
    category = [
        ('A', 'Pending owner decision', 'DEC-001 to DEC-009 define staging, data, providers, pilots and commercial policy.'),
        ('B', 'Pending owner approval', 'APR-001 to APR-004 cover narrowly scoped non-production actions. Final launch approval follows independent evidence.'),
        ('C', 'Pending owner information', 'Approved contracts, data-set references, test-asset names, locale/currency and named pilot leads.'),
        ('D', 'Pending credentials or access', 'ACC-001 to ACC-009. Direct secrets to the named secret store.'),
        ('E', 'Pending external service', 'Pinned Chatwoot runtime, provider onboarding and eligibility, and requested sandbox APIs.'),
        ('F', 'Pending verification', 'Remaining provider callbacks, shared-resource isolation, recovery, accessibility, human tests and final release review.'),
        ('G', 'Implementation dependent on response', 'Live adapter configuration and end-to-end integration can follow approval. Independent code work proceeds in parallel.'),
        ('H', 'Explicitly deferred', 'No requirements have been waived or removed. Production, outbound sends and real charges remain gated by explicit authorization.'),
    ]
    story.append(table(['Category', 'Disposition', 'Exact dependency group'], [[p(a, 'cell'), p(b, 'cell'), p(c, 'cell')] for a,b,c in category], [60, 144, COLUMN - 204]))
    case_heading = p('Case-by-case execution register', 'h2')
    case_heading.keepWithNext = False
    story.append(case_heading)
    dependent = {
        'S1.07':'D / DEC-003', 'S1.10':'C / DEC-004 and DEC-007',
        'S2.01':'A / DEC-008', 'S2.02':'D / DEC-005', 'S2.06':'E / DEC-003', 'S2.10':'B / DEC-007 and DEC-008',
        '0.01':'E / disposable Chatwoot host', '0.02':'D / DEC-003', '0.03':'E / DEC-003', '0.04':'D / DEC-003',
        '0.05':'E / pinned channel runtime', '0.08':'C / DEC-002', '0.09':'C / DEC-002 and DEC-006',
        '1.01':'E / DEC-003', '1.02':'E / DEC-003', '2.01':'D / DEC-002', '2.02':'C / DEC-002',
        '2.04':'D / DEC-002 or DEC-004', '2.05':'D / DEC-002 or DEC-004', '2.06':'E / DEC-002',
        '3.07':'D / DEC-003', '3.08':'E / verified provider delivery', '3.09':'E / verified survey channel',
        '4.03':'A / DEC-006', '4.10':'C / DEC-006 and DEC-007', '5.04':'C / DEC-009', '5.05':'C / DEC-009',
        '5.08':'C / DEC-007', '5.09':'F / DEC-001', '5.10':'B / DEC-007 and DEC-008',
    }
    module_for = dict(zip(['S1', 'S2', '0', '1', '2', '3', '4', '5'], [0,7,1,2,3,4,5,6]))
    case_rows, bands = [], []
    for prefix, index in module_for.items():
        module = data['modules'][index]
        bands.append(len(case_rows))
        case_rows.append([p(f'<b>{prefix}  {txt(module["name"])}</b> | {txt(module["owner"])}', 'cell', markup=True), '', '', ''])
        for row in (r for r in rows if r['id'].split('.')[0] == prefix):
            code = row['id']
            task = register_by_id[code]
            state = task['status']
            hue = GREEN if state == 'COMPLETED AND VERIFIED' else RED if state.startswith('BLOCKED') else BLUE if row['implementation'] == 'implemented' else AMBER if row['implementation'] == 'partial' else GRAY
            gate = dependent.get(code, 'F / engineering and acceptance evidence')
            dependency = ' | '.join(task['dependencies'])
            tests = ', '.join(row['tests']) or 'No case-local test recorded'
            detail = (f'<b>Dependency</b> {references(gate)}' + (f' | {txt(dependency)}' if dependency else '') +
                      f'<br/><b>Evidence</b> {txt(tests)}<br/><b>Next</b> {txt(task["next"])}')
            case_rows.append([
                p(f'<b>{code}</b><br/>{txt(task["priority"])}', 'cell', markup=True),
                p(f'<b>{txt(row["title"])}</b><br/>{txt(case_body(row))}', 'cell', markup=True),
                p(f'<font color="{hue.hexval()}"><b>{txt(state.capitalize())}</b></font><br/>{txt(row["implementation"].title())} | {txt(evidence(row))}', 'cell', markup=True),
                p(detail, 'cell', markup=True),
            ])
    story.append(table(['Case / priority', 'Required outcome', 'Implementation / proof', 'Dependency, evidence and next work'],
                       case_rows, [61, 174, 99, COLUMN - 334], bands))
    story.append(p('Cross-cutting requirements index', 'h2'))
    story.append(p('These brief entries remain binding alongside the cases above. The machine-readable register retains exact source text, linked subcases, tests, reviewer and blocker fields. A pending row means full case-level reconciliation, independent evidence or approval is still open.'))
    story.append(table(['Source ID', 'Brief obligation locator', 'State / proof'],
                       [[p(f'{r["id"]} / L{r["sourceLine"]}', 'cell'),
                         p(textwrap.shorten(re.sub(r'\s+', ' ', plain(r['originalText'])), width=108, placeholder=' ...'), 'cell'),
                         p(f'{r["implementation"].title()} / {r["verification"].title()}', 'cell')] for r in prose],
                       [90, COLUMN - 199, 109]))
    story.append(p(f'{code_point("docs/EXECUTION_REGISTER.md", commit)} | {code_point("docs/requirements.json", commit)} | {code_point("docs/ACCEPTANCE.md", commit)} | {code_point("docs/STATUS.md", commit)}', 'small', markup=True))

    section(story, 7, 'Consolidated decision questionnaire',
            'Use section 9 to answer once. You can accept the recommendations for routine decisions together, but named approvals for tests or hosted data require separate confirmation. Nothing in this packet authorizes production or a charge.')
    for index, d in enumerate(decisions):
        if index:
            story.append(PageBreak())
        mark = p(f'{d["id"]}  {d["title"]}', 'h2')
        mark.detail_anchor = d['id']
        story.extend([mark, sub('Priority / category', f'{d["priority"]} / {d["category"]}'), sub('Background', d['background']),
                      sub('Why your input is required', d['why']), sub('Work already completed', d['prepared']),
                      p('Exact question', 'label'), p(d['question'], 'quote'), Spacer(1, 7)])
        story.append(table(['Option', 'Path and advantages', 'Limitations, cost and implementation impact'],
                           [[p(k, 'cell'), p(f'<b>{txt(a)}</b><br/>{txt(b)}', 'cell', markup=True), p(c, 'cell')]
                            for k,a,b,c in d['options']], [48, 236, COLUMN - 284]))
        story.extend([sub('Recommendation', f'Option {d["recommend"]}. {d["reason"]}'),
                      sub('Consequence of delay', d['delay']), sub('After your answer', d['after']),
                      p(f'<b>My answer</b> {link("Go to the editable answer sheet", "#sec-9")}. Related cases {txt(d["tasks"])}.', 'small', markup=True),
                      p('Print worksheet   [ ] A     [ ] B     [ ] Accept recommendation     [ ] Custom', 'small'),
                      p('Additional instructions _______________________________________________________', 'small')])

    section(story, 8, 'Required access and external actions',
            'Complete only the actions that apply to your chosen path. Put passwords, API keys, recovery codes, signing secrets and private keys in the approved secret manager. The response sheet accepts non-secret references and status only.')
    for ident, decision, platform, minimum, scope, action, evidence_needed, cases, href in access:
        steps = ' '.join(f'{i}. {step}' for i, step in enumerate(re.split(r'(?<=\.) (?=[A-Z])', action), 1))
        story.append(KeepTogether([
            p(f'{ident}  {platform}', 'h2'), sub('Needed', minimum), sub('Least privilege', scope),
            sub('Owner action and configuration location', steps), sub('Prepared work and verification', evidence_needed),
            p(f'{references(decision)} | Cases {txt(cases)}' + (f' | {link("Official provider guidance", href)}' if href else ''), 'small', markup=True),
        ]))

    section(story, 9, 'Quick response answer sheet',
            'Choose A, B, Accept recommendation or Custom. Leave a choice blank if it is undecided. Add names, authorised asset references and constraints in Notes. The typed answer fields and printed boxes can both be completed.')
    answer_rows = []
    for d in decisions:
        ident = d['id']
        field_names.update({ident + '_answer', ident + '_notes'})
        answer_rows.append([p(references(ident), 'cell', markup=True), p(d['short'], 'cell'), p(d['recommend'], 'cell'),
            Answer(ident + '_answer', d['short'], 121, options=['Select / blank', 'A', 'B', 'Accept recommendation', 'Custom']),
            Answer(ident + '_notes', f'Non-secret notes for {ident}', 106, height=30)])
    story.append(table(['Decision', 'Short question', 'Rec.', 'My answer', 'Notes'], answer_rows, [58, COLUMN - 352, 35, 137, 122]))
    field_names.add('routine_recommendations')
    story.append(Table([[Answer('routine_recommendations', 'Accept all recommended routine paths subject to individual overrides and separate approvals', 14, checkbox=True),
        p('Accept routine recommendations where I left the answer blank. This does not grant permission for separate approvals.', 'small')]],
        colWidths=[24, COLUMN - 24], hAlign='LEFT'))
    story.append(p('The notes and approval checklist can be sent back as this same PDF. A saved blank checkbox means the permission is still pending.', 'small'))

    story.append(PageBreak())
    title = p('09  Approvals and access checklist', 'h1')
    title.detail_anchor = 'response-approvals'
    story.extend([title, p('Check each authorization only if it applies to a named non-production environment or asset. In the access checklist, a checked box means configured or supplied. Add the non-secret reference below.')])
    for ident, d, text in data['approvals']:
        field_names.add(ident)
        story.append(Table([[Answer(ident, text, 14, checkbox=True), p(f'<b>{ident}</b> | {txt(d)}<br/>{txt(text)}', 'cell', markup=True)]],
                           colWidths=[24, COLUMN - 24], hAlign='LEFT'))
    story.append(Spacer(1, 9))
    access_rows = []
    for ident, d, platform, *_ in access:
        field_names.update({ident, ident + '_reference'})
        access_rows.append([Answer(ident, f'{platform} access configured', 14, checkbox=True),
                            p(f'{ident} | {references(d)}', 'cell', markup=True), p(platform, 'cell'),
                            Answer(ident + '_reference', f'Non-secret location or status for {ident}', 144)])
    story.append(table(['Done', 'Access / decision', 'Items', 'Non-secret reference'], access_rows,
                       [43, 126, COLUMN - 330, 161]))
    field_names.add('additional_instructions')
    story.extend([p('Additional information or instructions', 'h3'),
                  Answer('additional_instructions', 'Additional non-secret information or conditions', COLUMN, height=48)])

    section(story, 10, 'Post-response execution plan',
            'Engineering work that has no owner dependency continues from the checkpoint. These steps describe work newly unlocked by a clear response.')
    sequence = [
        ('1', 'DEC-001', 'Prepare the approved non-production environment and pinned Chatwoot verification. Verify least-privilege secrets, health, isolated migrations, restore and rollback.'),
        ('2', 'DEC-002, DEC-003, DEC-004', 'Wire approved sandbox contracts, scoped channel onboarding, delivery and commerce events. Verify two directions, one sender, idempotence, no cross-tenant results and reconciled payment, refund and dispatch.'),
        ('3', 'DEC-005, DEC-006, DEC-009', 'Run isolated subscription, bilingual evaluation and attribution paths. Confirm money-flow separation, usage controls, data handling, comparable spend and measurable correctness.'),
        ('4', 'DEC-007', 'Rehearse two tenant pilots and the five-person usability protocol. Document 25 actions, wrong-send/price results, timings, device coverage, fixes and independent evidence.'),
        ('5', 'DEC-008', 'Reconcile all cases and control evidence, prepare operator runbook and commercial terms, and obtain separate release authorization. Public deployment and customer operations remain gated until authorized.'),
    ]
    story.append(table(['Order', 'Decision IDs', 'Executable work and verification'],
                       [[p(a, 'cell'), p(references(b), 'cell', markup=True), p(c, 'cell')] for a,b,c in sequence], [57, 154, COLUMN - 211]))
    story.append(p('Final acceptance requires evidence for every mandatory parent and child, independently reviewed tenant isolation and recovery, approved commercial/release terms, and verified pilot criteria. Keep deployment approvals separate from answer-sheet permission for sandbox tests.'))

    section(story, 11, 'Final project readiness assessment', 'Overall conclusion')
    story.append(p('NOT READY FOR PRODUCTION', 'h2'))
    readiness = [
        ('Functional', 'Local workflows run in synthetic tenants. Authoritative channels, providers, customer automation, billing, AI review and full manager/operations workflows remain open.'),
        ('Technical', 'Application and migrations can be reproduced. Integration is only verified at the recorded boundary and environment.'),
        ('Security', 'Local role, scoped query and recovery checks support the boundary. Production identity lifecycle, media policy, tenant surfaces, provider rotation, support auditing and independent security review remain release gates.'),
        ('Database', 'Native and fixture checks cover isolation, pooled context, migration and scoped scheduling. Staging recovery and production capacity remain unproven.'),
        ('Testing', 'Recorded fixture/browser checks passed. Real channels, external charge-independent proof, representative accessibility and human acceptance require further evidence.'),
        ('Infrastructure', 'Pinned local recipes and build automation exist. Approved staging, continuity, monitoring, secret ownership and deployment rollback remain pending.'),
        ('Deployment', 'No customer data rollout, production credit, live-number change or launch approval is recorded in the checkpoint.'),
    ]
    story.append(table(['Readiness dimension', 'Recorded assessment'], [[p(a,'cell'),p(b,'cell')] for a,b in readiness], [125, COLUMN - 125]))
    story.append(p(f'Use {link("the answer sheet", "#sec-9")}, save this PDF with responses and return it. Engineering will apply clear authorized instructions, verify dependent work and update the acceptance register.', markup=True))

    output.parent.mkdir(parents=True, exist_ok=True)
    doc = Packet(output, now, draft)
    doc.multiBuild(story)
    reader = PdfReader(output)
    fields = reader.get_fields()
    assert sum(not isinstance(entry, list) for entry in reader.outline) == 11
    assert sum(len(entry) for entry in reader.outline if isinstance(entry, list)) == len(decisions)
    assert set(fields) == field_names, f'Field mismatch: {field_names.symmetric_difference(set(fields))}'
    widget_names = set()
    for page in reader.pages:
        assert abs(float(page.mediabox.width) - WIDTH) < .01 and abs(float(page.mediabox.height) - HEIGHT) < .01
        for ref in page.get('/Annots', []):
            widget = ref.get_object()
            if widget.get('/Subtype') == '/Widget':
                widget_names.add(str(widget.get('/T')))
                assert widget.get('/AP', {}).get('/N') is not None
                assert int(widget.get('/F', 0)) & 4, 'Response widgets must be printable'
                x0, y0, x1, y1 = map(float, widget['/Rect'])
                assert 0 < x0 < x1 < WIDTH and 45 < y0 < y1 < HEIGHT - 37
    assert widget_names == field_names
    all_text = '\n'.join(page.extract_text() for page in reader.pages)
    assert 'NOT READY FOR PRODUCTION' in all_text and 'Quick response answer sheet' in all_text
    assert all(row['id'] in all_text for row in rows)
    assert all(d in all_text for d in decision_ids)
    values = {'DEC-001_answer': 'A', 'DEC-001_notes': 'Dummy form test', 'APR-001': '/Yes'}
    form_test = PdfWriter(clone_from=reader)
    form_test.update_page_form_field_values(None, values, auto_regenerate=False)
    scratch = BytesIO()
    form_test.write(scratch)
    restored = PdfReader(scratch)
    updated = restored.get_fields()
    assert all(updated[key].get('/V') == value for key, value in values.items())
    print(f'{len(reader.pages)} A4 pages, {len(fields)} interactive fields, {len(rows)} acceptance IDs: {output}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--draft', action='store_true')
    args = parser.parse_args()
    with (DOCS / 'project-report-data.json').open(encoding='utf-8-sig') as stream:
        data = json.load(stream)
    with (DOCS / 'requirements.json').open(encoding='utf-8-sig') as stream:
        manifest = json.load(stream)
    with (DOCS / 'EXECUTION_REGISTER.json').open(encoding='utf-8-sig') as stream:
        register = json.load(stream)
    render(data, manifest, register, ROOT / '.data' / 'pdfs' / 'report-draft.pdf' if args.draft else OUT, args.draft)
