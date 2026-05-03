import psycopg2
import time

conn = psycopg2.connect(
    dbname="testdb",
    user="user",
    password="pass",
    host="postgres"
)

cur = conn.cursor()
cur.execute("CREATE TABLE IF NOT EXISTS logs (id SERIAL, message TEXT);")
conn.commit()

while True:
    msg = f"log entry at {time.time()}"
    cur.execute("INSERT INTO logs (message) VALUES (%s)", (msg,))
    conn.commit()
    print(f"[POSTGRES APP] Inserted: {msg}")
    time.sleep(2)
