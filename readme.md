# Controllo Scadenze – Famiglia Casadei

Applicazione web in italiano per monitorare le scadenze di più aziende. Il profilo dimostrativo contiene quattro aziende e sedici scadenze inventate, distribuite intorno alla data di avvio.

## Avvio locale

Richiede Python 3.12.

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
flask --app app run --port 3000
```

Apri [l’applicazione locale](http://127.0.0.1:3000) e seleziona **Accedi alla demo**. Puoi usare anche l’utente `famiglia` e la password `Casadei-demo-2026`. Le modifiche sono salvate in `data/scadenze.sqlite3`. Imposta `DATABASE_PATH` per usare un percorso diverso. `PREVIEW_AUTOLOGIN=1` è riservato ad anteprime dimostrative personali.

## Funzionamento

- Il semaforo usa il fuso orario **Europe/Rome**. Rosso per le scadenze passate, giallo da oggi ai prossimi sette giorni inclusi, verde oltre sette giorni.
- Le scadenze completate passano all’archivio. Il comando **Ripristina** le rende nuovamente attive.
- I promemoria interni si generano al raggiungimento del preavviso impostato per ogni scadenza, anche per scadenze già trascorse. La pubblicazione con Compose aggiorna i promemoria ogni 15 minuti. Se configuri SMTP, lo stesso processo invia un riepilogo al destinatario impostato. Il comando manuale è `flask --app app promemoria`.
- Importa un file `.xlsx` dal modello dell’applicazione. Le aziende devono già esistere. Il file può contenere fino a 2.000 righe. Le righe con stesso titolo, azienda, data e categoria vengono ignorate. In caso di errore di validazione l’intero import viene annullato. L’esportazione include anche lo storico.

## Test

```bash
python -m unittest discover -s tests -v
node --check static/app.js
```

## Pubblicazione su un server Docker

Servono Docker Compose, un nome di dominio con record DNS puntato al server e porte 80 e 443 raggiungibili. Caddy gestisce HTTPS e conserva i certificati in un volume.

```bash
cp .env.example .env
chmod 600 .env
python -c 'import secrets; print(secrets.token_hex(32))'
python -c 'from getpass import getpass; from werkzeug.security import generate_password_hash; print(generate_password_hash(getpass("Nuova password: ")))'
```

Imposta il dominio in `APP_DOMAIN`, il nome utente in `APP_USERNAME`, il valore casuale in `SECRET_KEY` e l’hash in `APP_PASSWORD_HASH`. Mantieni gli apici singoli attorno all’hash per conservare i simboli `$`. Con `SEED_DEMO_DATA=1` il primo avvio inizializza il database con i soli dati dimostrativi. Compila le variabili `SMTP_*` soltanto se desideri ricevere email.

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f app promemoria
```

Verifica l’accesso dal dominio e il percorso `/health`. La modalità di produzione usa cookie di sessione su HTTPS e richiede credenziali personalizzate. Il database SQLite è sul volume persistente `dati`. Mantieni un solo servizio applicativo con questo volume e includi il database nei backup. Per creare una copia coerente durante l’esecuzione:

```bash
docker compose exec -T app python -c 'import sqlite3; source=sqlite3.connect("/data/scadenze.sqlite3"); target=sqlite3.connect("/tmp/casadei-backup.sqlite3"); source.backup(target); target.close(); source.close()'
docker compose cp app:/tmp/casadei-backup.sqlite3 ./casadei-backup.sqlite3
```
