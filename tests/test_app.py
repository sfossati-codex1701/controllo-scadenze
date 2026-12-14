import io
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch

from openpyxl import Workbook, load_workbook
from werkzeug.security import generate_password_hash

from app import HEADERS, create_app, today


class ScadenzeTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.app = create_app({
            "TESTING": True, "DEMO": True, "AUTOLOGIN": False, "USERNAME": "famiglia",
            "DATABASE": str(Path(directory.name) / "test.sqlite3"),
            "PASSWORD_HASH": generate_password_hash("Casadei-demo-2026", method="pbkdf2:sha256:1000"),
        })
        self.client = self.app.test_client()

    def login(self):
        response = self.client.post("/api/login", json={"username":"famiglia", "password":"Casadei-demo-2026"})
        self.assertEqual(response.status_code, 200)
        return {"X-CSRF-Token": response.json["csrf"]}

    def data(self):
        return self.client.get("/api/data").json

    def spreadsheet(self, rows):
        workbook = Workbook()
        workbook.active.append(HEADERS)
        for row in rows:
            workbook.active.append(row)
            for cell in workbook.active[workbook.active.max_row]:
                if cell.data_type == "f":
                    cell.data_type = "s"
        content = io.BytesIO()
        workbook.save(content)
        content.seek(0)
        return {"file": (content, "scadenze.xlsx")}

    def test_accesso_protetto_csrf_e_uscita(self):
        self.assertEqual(self.client.get("/api/data").status_code, 401)
        self.assertEqual(self.client.get("/api/excel").status_code, 401)
        self.assertEqual(self.client.post("/api/login", json={"username":"famiglia","password":"errata"}).status_code, 401)
        headers = self.login()
        self.assertEqual(self.client.post("/api/companies", json={"name":"Test"}).status_code, 403)
        self.assertEqual(self.client.post("/api/logout", json={}, headers=headers).status_code, 200)
        self.assertEqual(self.client.get("/api/data").status_code, 401)

    def test_aziende_scadenze_archivio_e_ripristino(self):
        headers = self.login()
        company = self.client.post("/api/companies", json={"name":"Azienda esempio"}, headers=headers).json["id"]
        self.assertEqual(self.client.put(f"/api/companies/{company}", json={"name":"Azienda aggiornata"}, headers=headers).status_code, 200)
        self.assertEqual(self.client.post("/api/companies", json={"name":"azienda aggiornata"}, headers=headers).status_code, 409)
        content = dict(title="Adempimento prova", company_id=company, category="Fiscale", due=today().isoformat(),
                       lead=4, notes="Dimostrazione", amount="21,25")
        created = self.client.post("/api/deadlines", json=content, headers=headers)
        self.assertEqual(created.status_code, 200)
        item_id = created.json["id"]
        endpoint = f"/api/deadlines/{item_id}"
        content["title"] = "Adempimento aggiornato"
        self.assertEqual(self.client.put(endpoint, json=content, headers=headers).status_code, 200)
        self.assertEqual(self.client.post(endpoint + "/complete", json={"completed":True}, headers=headers).status_code, 200)
        item = next(item for item in self.data()["deadlines"] if item["id"] == item_id)
        self.assertEqual((item["title"], item["completed"], item["amount"]), ("Adempimento aggiornato", today().isoformat(), 21.25))
        self.assertEqual(self.client.post(endpoint + "/complete", json={"completed":False}, headers=headers).status_code, 200)
        self.assertIsNone(next(item for item in self.data()["deadlines"] if item["id"] == item_id)["completed"])

    def test_promemoria_automatici_idempotenti(self):
        headers = self.login()
        company = self.data()["companies"][0]["id"]
        content = dict(title="Promemoria prova", company_id=company, category="Fiscale",
                       due=(today()+timedelta(days=2)).isoformat(), lead=2)
        item_id = self.client.post("/api/deadlines", json=content, headers=headers).json["id"]
        with patch.dict("os.environ", {"SMTP_HOST":""}):
            self.assertEqual(self.app.test_cli_runner().invoke(args=["promemoria"]).exit_code, 0)
        matching = [item for item in self.data()["notifications"] if item["deadline_id"] == item_id]
        self.assertEqual(len(matching), 1)
        self.client.post("/api/notifications/read", json={"ids":[matching[0]["id"]]}, headers=headers)
        matching = [item for item in self.data()["notifications"] if item["deadline_id"] == item_id]
        self.assertEqual(len(matching), 1)
        self.assertEqual(matching[0]["seen"], 1)

    def test_promemoria_email_inviato_una_sola_volta(self):
        variables = {
            "SMTP_HOST": "smtp.example.org", "SMTP_PORT": "587", "SMTP_USER": "",
            "SMTP_FROM": "scadenze@example.org", "SMTP_TO": "destinatario@example.org",
        }
        with patch.dict("os.environ", variables), patch("app.smtplib.SMTP") as smtp:
            client = smtp.return_value.__enter__.return_value
            runner = self.app.test_cli_runner()
            self.assertEqual(runner.invoke(args=["promemoria"]).exit_code, 0)
            self.assertEqual(runner.invoke(args=["promemoria"]).exit_code, 0)
            client.starttls.assert_called_once()
            client.send_message.assert_called_once()
            message = client.send_message.call_args.args[0]
            self.assertIn("Liquidazione IVA mensile", message.get_content())

    def test_importazione_atomica_ed_esportazione_excel(self):
        headers = self.login()
        company = self.data()["companies"][0]["name"]
        row = ("=Titolo dimostrativo", company, "Fiscale", today().isoformat(), 100, 5, "Prova", None)
        invalid = ("Data errata", company, "Fiscale", "non valida")
        initial = len(self.data()["deadlines"])
        failure = self.client.post("/api/excel", data=self.spreadsheet([row, invalid]), headers=headers)
        self.assertEqual(failure.status_code, 400)
        self.assertEqual(len(self.data()["deadlines"]), initial)
        result = self.client.post("/api/excel", data=self.spreadsheet([row, row]), headers=headers)
        self.assertEqual(result.json, {"imported": 1, "skipped": 1})
        original = self.client.get("/api/excel")
        workbook = load_workbook(io.BytesIO(original.data))
        self.assertEqual(tuple(cell.value for cell in workbook.active[1]), HEADERS)
        exported = next(cells[0] for cells in workbook.active.iter_rows(min_row=2) if cells[0].value == row[0])
        self.assertEqual(exported.data_type, "s")
        again = self.client.post("/api/excel", data={"file": (io.BytesIO(original.data),"roundtrip.xlsx")}, headers=headers)
        self.assertEqual(again.json, {"imported": 0, "skipped": initial + 1})
        self.assertEqual(self.client.get("/api/excel?modello=1").status_code, 200)

    def test_modalita_produzione_e_cookie(self):
        with patch.dict("os.environ", {"APP_MODE":"production", "APP_PASSWORD_HASH":""}):
            with self.assertRaises(RuntimeError):
                create_app()
        with tempfile.TemporaryDirectory() as directory, patch.dict("os.environ", {
            "APP_MODE":"production", "SECRET_KEY":"x"*40,
            "APP_PASSWORD_HASH":generate_password_hash("configurazione-test",method="pbkdf2:sha256:1000"),
            "DATABASE_PATH":str(Path(directory)/"production.sqlite3"),
            "SEED_DEMO_DATA":"1", "APP_USERNAME":"esempio", "PREVIEW_AUTOLOGIN":"1",
        }):
            client = create_app().test_client()
            client.get("/").close()
            self.assertIsNone(client.get("/api/session").json["user"])
            self.assertFalse(client.get("/api/session").json["demo"])
            response = client.post("/api/login", json={"username":"esempio","password":"configurazione-test"})
            self.assertIn("Secure", response.headers["Set-Cookie"])
            self.assertEqual(len(client.get("/api/data").json["companies"]), 4)


if __name__ == "__main__":
    unittest.main()
