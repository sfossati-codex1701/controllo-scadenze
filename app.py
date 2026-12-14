import io
import os
import secrets
import smtplib
import sqlite3
import ssl
from contextlib import contextmanager
from datetime import date, datetime, timedelta
from email.message import EmailMessage
from functools import wraps
from pathlib import Path
from zoneinfo import ZoneInfo

from flask import Flask, abort, jsonify, request, send_file, session
from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font, PatternFill
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.middleware.proxy_fix import ProxyFix

ZONE = ZoneInfo("Europe/Rome")
CATEGORIES = ("Fiscale", "Contributi", "Contratti", "Amministrazione", "Assicurazioni", "Altro")
HEADERS = ("Titolo", "Azienda", "Categoria", "Data", "Importo", "Promemoria (giorni)", "Note", "Completata il")


def today():
    return datetime.now(ZONE).date()


def create_app(config=None):
    app = Flask(__name__, static_folder="static", static_url_path="/static")
    mode = os.getenv("APP_MODE", "demo")
    if mode not in ("demo", "production"):
        raise RuntimeError("APP_MODE deve essere demo o production.")
    app.config.update(
        DEMO=mode == "demo", AUTOLOGIN=os.getenv("PREVIEW_AUTOLOGIN") == "1",
        SEED_DEMO=os.getenv("SEED_DEMO_DATA") == "1",
        SECRET_KEY=os.getenv("SECRET_KEY") or secrets.token_hex(32),
        DATABASE=os.getenv("DATABASE_PATH", "data/scadenze.sqlite3"),
        USERNAME=os.getenv("APP_USERNAME", "famiglia"),
        PASSWORD_HASH=os.getenv("APP_PASSWORD_HASH"),
        SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=mode == "production",
        PERMANENT_SESSION_LIFETIME=timedelta(hours=12),
        MAX_CONTENT_LENGTH=4 * 1024 * 1024,
    )
    if config:
        app.config.update(config)
    if mode == "production" and (len(os.getenv("SECRET_KEY", "")) < 32 or not app.config["PASSWORD_HASH"]):
        raise RuntimeError("Impostare SECRET_KEY e APP_PASSWORD_HASH per la produzione.")
    if app.config["DEMO"] and not app.config["PASSWORD_HASH"]:
        app.config["PASSWORD_HASH"] = generate_password_hash("Casadei-demo-2026")
    if os.getenv("TRUST_PROXY") == "1":
        app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1)
    Path(app.config["DATABASE"]).parent.mkdir(parents=True, exist_ok=True)

    @contextmanager
    def db():
        connection = sqlite3.connect(app.config["DATABASE"], timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys=ON")
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def payload():
        data = request.get_json(silent=True)
        if not isinstance(data, dict):
            abort(400)
        return data

    @app.after_request
    def headers(response):
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        if request.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    for code, message in [(400, "Dati non validi."), (401, "Accesso richiesto."), (403, "Sessione non valida."), (404, "Elemento non trovato."), (413, "File troppo grande."), (429, "Troppi tentativi. Riprova tra 15 minuti.")]:
        app.register_error_handler(code, lambda error, message=message: (jsonify(error=message), error.code))

    def login_session():
        session.clear()
        session.permanent = True
        session["user"] = app.config["USERNAME"]
        session["csrf"] = secrets.token_urlsafe(32)

    def protected(handler):
        @wraps(handler)
        def wrapper(*args, **kwargs):
            if session.get("user") != app.config["USERNAME"]:
                abort(401)
            if request.method not in ("GET", "HEAD") and not secrets.compare_digest(
                session.get("csrf", ""), request.headers.get("X-CSRF-Token", "")
            ):
                abort(403)
            return handler(*args, **kwargs)
        return wrapper

    def company_values(payload):
        name = str(payload.get("name") or "").strip()
        code = str(payload.get("code") or "").strip()
        if not name or len(name) > 100 or len(code) > 40:
            raise ValueError("Verifica il nome e il codice dell’azienda.")
        return name, code

    def deadline_values(payload, connection):
        title = str(payload.get("title") or "").strip()
        notes = str(payload.get("notes") or "").strip()
        category = payload.get("category")
        if not title or len(title) > 150 or len(notes) > 2000 or category not in CATEGORIES:
            raise ValueError("Verifica titolo, categoria e note.")
        raw_due = payload.get("due")
        if isinstance(raw_due, datetime):
            raw_due = raw_due.date()
        try:
            due = date.fromisoformat(str(raw_due)).isoformat()
            lead = int(payload.get("lead") if payload.get("lead") not in (None, "") else 7)
            amount = None if payload.get("amount") in (None, "") else round(float(str(payload["amount"]).replace(",", ".")), 2)
            company = int(payload.get("company_id") or 0)
        except (ValueError, TypeError, OverflowError) as error:
            raise ValueError("Verifica data, importo e giorni di preavviso.") from error
        if not 0 <= lead <= 365 or amount is not None and not 0 <= amount <= 1e9:
            raise ValueError("Importo o giorni di preavviso fuori intervallo.")
        if not connection.execute("SELECT id FROM companies WHERE id=?", (company,)).fetchone():
            raise ValueError("Seleziona un’azienda valida.")
        return title, company, category, due, amount, lead, notes

    with db() as connection:
        connection.executescript("""
            CREATE TABLE IF NOT EXISTS companies(
                id INTEGER PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, code TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT 'violet'
            );
            CREATE TABLE IF NOT EXISTS deadlines(
                id INTEGER PRIMARY KEY, title TEXT NOT NULL, company_id INTEGER NOT NULL REFERENCES companies(id),
                category TEXT NOT NULL, due TEXT NOT NULL, amount REAL, lead INTEGER NOT NULL DEFAULT 7,
                notes TEXT NOT NULL DEFAULT '', completed TEXT
            );
            CREATE TABLE IF NOT EXISTS notifications(
                id INTEGER PRIMARY KEY, deadline_id INTEGER NOT NULL UNIQUE REFERENCES deadlines(id) ON DELETE CASCADE,
                created TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, mailed INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS login_attempts(client TEXT NOT NULL, attempted INTEGER NOT NULL);
            CREATE INDEX IF NOT EXISTS login_attempts_client ON login_attempts(client, attempted);
            CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE INDEX IF NOT EXISTS deadlines_due ON deadlines(completed, due);
        """)
        if (app.config["DEMO"] or app.config["SEED_DEMO"]) and connection.execute(
            "INSERT OR IGNORE INTO settings VALUES ('demo_seeded','1')"
        ).rowcount and not connection.execute("SELECT 1 FROM companies").fetchone():
            names = [("Casadei Holding", "DEMO-01", "violet"), ("Studio Casadei", "DEMO-02", "blue"),
                     ("Immobiliare Aurora", "DEMO-03", "amber"), ("Casadei Servizi", "DEMO-04", "mint")]
            company_ids = [connection.execute("INSERT INTO companies(name,code,color) VALUES (?,?,?)", item).lastrowid for item in names]
            records = [
                ("Liquidazione IVA mensile", 0, "Fiscale", -2, 2450),
                ("Versamento contributi INPS", 1, "Contributi", 1, 1280),
                ("Rinnovo polizza fabbricato", 2, "Assicurazioni", 4, 860),
                ("Pagamento ritenute F24", 3, "Fiscale", 6, 540),
                ("Rinnovo contratto di locazione", 2, "Contratti", 12, 1800),
                ("Deposito verbale societario", 0, "Amministrazione", 17, None),
                ("Rinnovo PEC", 1, "Amministrazione", 23, 45),
                ("Acconto imposte", 0, "Fiscale", 32, 3100),
                ("Revisione contratto forniture", 3, "Contratti", 42, None),
                ("Premio assicurativo annuale", 2, "Assicurazioni", 51, 950),
                ("Invio comunicazione periodica", 1, "Amministrazione", 63, None),
                ("Rinnovo licenza gestionale", 3, "Altro", 78, 290),
                ("Versamento saldo IMU", 2, "Fiscale", -23, 665),
                ("Aggiornamento fascicolo soci", 0, "Amministrazione", -14, None),
                ("Pagamento bollo auto aziendale", 3, "Fiscale", -7, 240),
                ("Deposito bilancio dimostrativo", 0, "Amministrazione", -5, None),
            ]
            for index, (title, company, category, offset, amount) in enumerate(records):
                due = (today() + timedelta(days=offset)).isoformat()
                connection.execute(
                    "INSERT INTO deadlines(title,company_id,category,due,amount,completed) VALUES (?,?,?,?,?,?)",
                    (title, company_ids[company], category, due, amount, due if index >= 12 else None)
                )

    def refresh_reminders(connection):
        current = today().isoformat()
        connection.execute("""
            INSERT OR IGNORE INTO notifications(deadline_id, created)
            SELECT id, ? FROM deadlines
            WHERE completed IS NULL AND date(due, '-' || lead || ' days') <= ?
        """, (current, current))

    @app.get("/")
    def index():
        if app.config["DEMO"] and app.config["AUTOLOGIN"] and not session.get("user") and not session.get("signed_out"):
            login_session()
        response = app.send_static_file("index.html")
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/health")
    def health():
        with db() as connection:
            connection.execute("SELECT 1")
        return jsonify(stato="attivo")

    @app.get("/api/session")
    def get_session():
        return jsonify(user=session.get("user"), csrf=session.get("csrf"), demo=app.config["DEMO"])

    @app.post("/api/login")
    def login():
        data = payload()
        username = str(data.get("username") or "")[:100]
        password = str(data.get("password") or "")[:300]
        now = int(datetime.now(ZONE).timestamp())
        account = app.config["USERNAME"]
        client = request.remote_addr or "local"
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute("DELETE FROM login_attempts WHERE attempted < ?", (now - 900,))
            if connection.execute("SELECT count(*) FROM login_attempts WHERE client=?", (client,)).fetchone()[0] >= 8:
                abort(429)
            valid = check_password_hash(app.config["PASSWORD_HASH"], password)
            if username != account or not valid:
                connection.execute("INSERT INTO login_attempts VALUES (?,?)", (client, now))
                return jsonify(error="Nome utente o password non validi."), 401
            connection.execute("DELETE FROM login_attempts WHERE client=?", (client,))
        login_session()
        return get_session()

    @app.post("/api/logout")
    @protected
    def logout():
        session.clear()
        session["signed_out"] = True
        return jsonify(ok=True)

    @app.get("/api/data")
    @protected
    def fetch_data():
        with db() as connection:
            refresh_reminders(connection)
            companies = [dict(row) for row in connection.execute("SELECT * FROM companies ORDER BY id")]
            deadlines = [dict(row) for row in connection.execute("SELECT * FROM deadlines ORDER BY due,id")]
            notifications = [dict(row) for row in connection.execute("""
                SELECT n.*,d.title,d.due FROM notifications n JOIN deadlines d ON d.id=n.deadline_id
                WHERE d.completed IS NULL ORDER BY n.seen,d.due,n.id
            """)]
        return jsonify(companies=companies, deadlines=deadlines, notifications=notifications,
                       today=today().isoformat(), categories=CATEGORIES)

    @app.post("/api/notifications/read")
    @protected
    def mark_read():
        ids = payload().get("ids")
        if not isinstance(ids, list) or not all(isinstance(item, int) for item in ids):
            abort(400)
        with db() as connection:
            connection.executemany("UPDATE notifications SET seen=1 WHERE id=?", [(item,) for item in ids])
        return jsonify(ok=True)

    @app.route("/api/companies", methods=["POST"])
    @app.route("/api/companies/<int:item_id>", methods=["PUT"])
    @protected
    def save_company(item_id=None):
        try:
            name, code = company_values(payload())
            with db() as connection:
                if item_id is None:
                    colors = ("violet", "blue", "amber", "mint")
                    index = connection.execute("SELECT count(*) FROM companies").fetchone()[0]
                    item_id = connection.execute(
                        "INSERT INTO companies(name,code,color) VALUES (?,?,?)", (name, code, colors[index % len(colors)])
                    ).lastrowid
                elif not connection.execute("UPDATE companies SET name=?,code=? WHERE id=?", (name, code, item_id)).rowcount:
                    abort(404)
            return jsonify(id=item_id)
        except sqlite3.IntegrityError:
            return jsonify(error="Esiste già un’azienda con questo nome."), 409
        except ValueError as error:
            return jsonify(error=str(error)), 400

    @app.post("/api/deadlines")
    @app.put("/api/deadlines/<int:item_id>")
    @protected
    def save_deadline(item_id=None):
        try:
            with db() as connection:
                values = deadline_values(payload(), connection)
                if item_id is None:
                    item_id = connection.execute(
                        "INSERT INTO deadlines(title,company_id,category,due,amount,lead,notes) VALUES (?,?,?,?,?,?,?)", values
                    ).lastrowid
                else:
                    previous = connection.execute("SELECT due,lead FROM deadlines WHERE id=?", (item_id,)).fetchone()
                    if previous is None:
                        abort(404)
                    connection.execute(
                        "UPDATE deadlines SET title=?,company_id=?,category=?,due=?,amount=?,lead=?,notes=? WHERE id=?", (*values, item_id)
                    )
                    if (previous["due"], previous["lead"]) != (values[3], values[5]):
                        connection.execute("DELETE FROM notifications WHERE deadline_id=?", (item_id,))
            return jsonify(id=item_id)
        except ValueError as error:
            return jsonify(error=str(error)), 400

    @app.post("/api/deadlines/<int:item_id>/complete")
    @protected
    def complete(item_id):
        completed = payload().get("completed")
        if not isinstance(completed, bool):
            abort(400)
        with db() as connection:
            if not connection.execute("UPDATE deadlines SET completed=? WHERE id=?", (today().isoformat() if completed else None, item_id)).rowcount:
                abort(404)
            if not completed:
                connection.execute("DELETE FROM notifications WHERE deadline_id=?", (item_id,))
        return jsonify(ok=True)

    @app.get("/api/excel")
    @protected
    def export_excel():
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Scadenze"
        sheet.append(HEADERS)
        for cell, width in zip(sheet[1], (38, 29, 22, 16, 15, 23, 42, 18)):
            cell.font = Font(bold=True, color="FFFFFF")
            cell.fill = PatternFill("solid", fgColor="6544D5")
            sheet.column_dimensions[cell.column_letter].width = width
        if request.args.get("modello") != "1":
            with db() as connection:
                for row in connection.execute("""
                    SELECT d.title,c.name,d.category,d.due,d.amount,d.lead,d.notes,d.completed
                    FROM deadlines d JOIN companies c ON c.id=d.company_id ORDER BY d.due,d.id
                """):
                    sheet.append(tuple(row))
                    for cell in sheet[sheet.max_row]:
                        if cell.data_type == "f":
                            cell.data_type = "s"
        sheet.freeze_panes = "A2"
        sheet.auto_filter.ref = sheet.dimensions
        buffer = io.BytesIO()
        workbook.save(buffer)
        buffer.seek(0)
        filename = "modello-scadenze.xlsx" if request.args.get("modello") == "1" else "scadenze-casadei.xlsx"
        return send_file(buffer, download_name=filename, as_attachment=True)

    @app.post("/api/excel")
    @protected
    def import_excel():
        upload = request.files.get("file")
        if not upload or not upload.filename.lower().endswith(".xlsx"):
            return jsonify(error="Seleziona un file Excel .xlsx."), 400
        try:
            from zipfile import ZipFile
            with ZipFile(upload.stream) as archive:
                if sum(member.file_size for member in archive.infolist()) > 24 * 1024 * 1024:
                    raise ValueError("Il file Excel è troppo grande dopo la decompressione.")
            upload.stream.seek(0)
            workbook = load_workbook(upload.stream, read_only=True, data_only=True)
        except ValueError as error:
            return jsonify(error=str(error)), 400
        except Exception:
            return jsonify(error="Il file Excel non è leggibile."), 400
        try:
            with db() as connection:
                connection.execute("BEGIN IMMEDIATE")
                rows = workbook.active.iter_rows(values_only=True, max_col=len(HEADERS))
                header = next(rows, ())
                if tuple(header[:4]) != HEADERS[:4]:
                    raise ValueError("Usa le intestazioni del modello Excel.")
                companies = {row["name"].casefold(): row["id"] for row in connection.execute("SELECT id,name FROM companies")}
                existing = {tuple(row) for row in connection.execute(
                    "SELECT title,company_id,due,category FROM deadlines"
                )}
                imported = skipped = 0
                for index, row in enumerate(rows, 2):
                    if index > 2001:
                        raise ValueError("Il file può contenere al massimo 2.000 righe.")
                    if not any(value is not None for value in row):
                        continue
                    title, company, category, due, amount, lead, notes, completed = row
                    company_id = companies.get(str(company).strip().casefold())
                    try:
                        values = deadline_values(dict(title=title, company_id=company_id, category=category, due=due,
                                                      amount=amount, lead=lead, notes=notes), connection)
                        if isinstance(completed, datetime):
                            completed = completed.date()
                        completed = date.fromisoformat(str(completed)).isoformat() if completed else None
                    except ValueError as error:
                        raise ValueError(f"Riga {index} · {error}") from error
                    key = (values[0], values[1], values[3], values[2])
                    if key in existing:
                        skipped += 1
                        continue
                    connection.execute(
                        "INSERT INTO deadlines(title,company_id,category,due,amount,lead,notes,completed) VALUES (?,?,?,?,?,?,?,?)",
                        (*values, completed)
                    )
                    existing.add(key)
                    imported += 1
        except ValueError as error:
            return jsonify(error=str(error)), 400
        finally:
            workbook.close()
        return jsonify(imported=imported, skipped=skipped)

    @app.cli.command("promemoria")
    def reminders_command():
        with db() as connection:
            connection.execute("BEGIN IMMEDIATE")
            refresh_reminders(connection)
            mail_host = os.getenv("SMTP_HOST")
            if not mail_host:
                print("Promemoria interni aggiornati.")
                return
            sender, recipient = os.environ["SMTP_FROM"], os.environ["SMTP_TO"]
            pending = connection.execute("""
                SELECT n.id,d.title,d.due,c.name FROM notifications n
                JOIN deadlines d ON d.id=n.deadline_id JOIN companies c ON c.id=d.company_id
                WHERE n.mailed=0 AND d.completed IS NULL ORDER BY d.due
            """).fetchall()
            if not pending:
                print("Nessuna email da inviare.")
                return
            message = EmailMessage()
            message["Subject"], message["From"], message["To"] = "Promemoria scadenze · Famiglia Casadei", sender, recipient
            message.set_content("Scadenze da verificare:\n\n" + "\n".join(
                f"• {row['title']} · {row['name']} · {date.fromisoformat(row['due']):%d/%m/%Y}" for row in pending
            ))
            with smtplib.SMTP(mail_host, int(os.getenv("SMTP_PORT", "587")), timeout=15) as mail:
                mail.starttls(context=ssl.create_default_context())
                if os.getenv("SMTP_USER"):
                    mail.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
                mail.send_message(message)
            connection.executemany("UPDATE notifications SET mailed=1 WHERE id=?", [(row["id"],) for row in pending])
            print(f"Promemoria inviati: {len(pending)}.")

    return app
