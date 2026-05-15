"""
FraudShield v2 — Banking Fraud Detection System
"""

import os
import threading
import webbrowser
import time
import datetime
from flask import Flask, request, jsonify, render_template, session
from flask_cors import CORS
import mysql.connector
from mysql.connector import Error

BASE_DIR = os.path.dirname(os.path.abspath(__file__))

app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, 'templates'),
    static_folder=os.path.join(BASE_DIR, 'static')
)
app.secret_key = 'fraudshield_secret_key_2024'
CORS(app, supports_credentials=True)

# ─────────────────────────────────────────────────────────────
# DB CONFIG
# ─────────────────────────────────────────────────────────────
DB_CONFIG = {
    "host":     "localhost",
    "user":     "root",
    "password": "root",
    "database": "fraud_detection_db"
}


def get_connection():
    return mysql.connector.connect(**DB_CONFIG)


def db_query(sql, params=None, fetch=None, commit=False):
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.execute(sql, params or ())
        if commit:
            conn.commit()
            return cursor.lastrowid
        if fetch == "one":  return cursor.fetchone()
        if fetch == "all":  return cursor.fetchall()
        return None
    except Error as e:
        if conn: conn.rollback()
        raise e
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# AUTH HELPERS
# ══════════════════════════════════════════════════════════════

def current_user():
    return session.get('user')

def require_login(fn):
    from functools import wraps
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_user():
            return jsonify({"error": "Not logged in"}), 401
        return fn(*args, **kwargs)
    return wrapper

def require_role(*roles):
    from functools import wraps
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            u = current_user()
            if not u:
                return jsonify({"error": "Not logged in"}), 401
            if u['role'] not in roles:
                return jsonify({"error": "Access denied"}), 403
            return fn(*args, **kwargs)
        return wrapper
    return decorator


# ══════════════════════════════════════════════════════════════
# FRONTEND
# ══════════════════════════════════════════════════════════════

@app.route('/')
def index():
    return render_template('index.html')


# ══════════════════════════════════════════════════════════════
# AUTH ROUTES
# ══════════════════════════════════════════════════════════════

@app.route('/auth/login', methods=['POST'])
def login():
    d        = request.json
    username = d.get('username', '').strip()
    password = d.get('password', '').strip()

    # Look up user by username, then check stored password
    user = db_query(
        "SELECT * FROM users WHERE username=%s", (username,), fetch="one")
    if not user:
        return jsonify({"error": "User not found"}), 401
    if user['password'] != password:
        return jsonify({"error": "Invalid credentials"}), 401

    session['user'] = {
        "user_id":     user['user_id'],
        "username":    user['username'],
        "role":        user['role'],
        "customer_id": user['customer_id']
    }
    return jsonify({
        "message":     "Login successful",
        "username":    user['username'],
        "role":        user['role'],
        "customer_id": user['customer_id']
    })


@app.route('/auth/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({"message": "Logged out"})


@app.route('/auth/me', methods=['GET'])
def me():
    u = current_user()
    if not u:
        return jsonify({"error": "Not logged in"}), 401
    return jsonify(u)


# ══════════════════════════════════════════════════════════════
# CUSTOMERS  (admin only for list/create/delete; customer sees own)
# ══════════════════════════════════════════════════════════════

@app.route('/customers', methods=['GET'])
@require_login
def get_customers():
    u = current_user()
    # Customers with phone numbers (GROUP_CONCAT) and account count
    sql = """
        SELECT c.customer_id, c.name, c.email, c.street, c.city, c.state, c.created_at,
               GROUP_CONCAT(DISTINCT cp.phone_number ORDER BY cp.phone_id SEPARATOR ', ') AS phone_numbers,
               COUNT(DISTINCT a.account_id) AS account_count
        FROM customers c
        LEFT JOIN customer_phones cp ON c.customer_id = cp.customer_id
        LEFT JOIN accounts         a  ON c.customer_id = a.customer_id
        {where}
        GROUP BY c.customer_id
        ORDER BY c.customer_id
    """
    if u['role'] == 'customer':
        rows = db_query(sql.format(where="WHERE c.customer_id=%s"),
                        (u['customer_id'],), fetch="all")
    else:
        rows = db_query(sql.format(where=""), fetch="all")
    return jsonify(rows)


@app.route('/customers/<int:cid>', methods=['GET'])
@require_login
def get_customer(cid):
    u = current_user()
    if u['role'] == 'customer' and u['customer_id'] != cid:
        return jsonify({"error": "Access denied"}), 403
    sql = """
        SELECT c.customer_id, c.name, c.email, c.street, c.city, c.state, c.created_at,
               GROUP_CONCAT(DISTINCT cp.phone_number ORDER BY cp.phone_id SEPARATOR ', ') AS phone_numbers
        FROM customers c
        LEFT JOIN customer_phones cp ON c.customer_id = cp.customer_id
        WHERE c.customer_id=%s
        GROUP BY c.customer_id
    """
    row = db_query(sql, (cid,), fetch="one")
    return jsonify(row) if row else (jsonify({"error": "Not found"}), 404)


@app.route('/customers', methods=['POST'])
@require_role('admin')
def add_customer():
    """
    Payload: { name, email, street, city, state, phones: ["9876543210", ...] }
    Single transaction:
      1. INSERT into customers
      2. INSERT each phone into customer_phones
      3. INSERT into users  (username=name, password=name, role='customer')
    All three succeed or all roll back.
    """
    d      = request.json
    phones = d.get('phones', [])
    name   = d.get('name', '').strip()
    conn   = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        conn.start_transaction()

        # Step 1: insert customer
        cursor.execute(
            "INSERT INTO customers (name,email,street,city,state) VALUES (%s,%s,%s,%s,%s)",
            (name, d['email'], d.get('street'), d.get('city'), d.get('state')))
        new_id = cursor.lastrowid

        # Step 2: insert phone numbers
        for phone in phones:
            phone = str(phone).strip()
            if phone:
                cursor.execute(
                    "INSERT INTO customer_phones (customer_id,phone_number) VALUES (%s,%s)",
                    (new_id, phone))

        # Step 3: create login account (username = password = customer name)
        cursor.execute(
            "INSERT INTO users (username,password,role,customer_id) VALUES (%s,%s,'customer',%s)",
            (name, name, new_id))

        conn.commit()
        return jsonify({"message": "Customer created", "customer_id": new_id}), 201
    except Error as e:
        if conn: conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


@app.route('/customers/<int:cid>', methods=['PUT'])
@require_role('admin')
def update_customer(cid):
    """
    Payload: { name, email, street, city, state, phones: [...] }
    Replaces all phones for the customer.
    """
    d      = request.json
    phones = d.get('phones', [])
    conn   = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        conn.start_transaction()

        cursor.execute(
            "UPDATE customers SET name=%s,email=%s,street=%s,city=%s,state=%s WHERE customer_id=%s",
            (d['name'], d['email'], d.get('street'), d.get('city'), d.get('state'), cid))

        if phones:
            cursor.execute("DELETE FROM customer_phones WHERE customer_id=%s", (cid,))
            for phone in phones:
                phone = str(phone).strip()
                if phone:
                    cursor.execute(
                        "INSERT INTO customer_phones (customer_id,phone_number) VALUES (%s,%s)",
                        (cid, phone))

        conn.commit()
        return jsonify({"message": "Customer updated"})
    except Error as e:
        if conn: conn.rollback()
        return jsonify({"error": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


@app.route('/customers/<int:cid>', methods=['DELETE'])
@require_role('admin')
def delete_customer(cid):
    db_query("DELETE FROM customers WHERE customer_id=%s", (cid,), commit=True)
    return jsonify({"message": "Customer deleted"})


@app.route('/customers/<int:cid>/transactions', methods=['GET'])
@require_login
def get_customer_transactions(cid):
    u = current_user()
    if u['role'] == 'customer' and u['customer_id'] != cid:
        return jsonify({"error": "Access denied"}), 403
    rows = db_query(
        "SELECT * FROM customer_transaction_history WHERE customer_id=%s",
        (cid,), fetch="all")
    return jsonify(rows or [])


# ══════════════════════════════════════════════════════════════
# ACCOUNTS
# ══════════════════════════════════════════════════════════════

@app.route('/accounts', methods=['GET'])
@require_login
def get_accounts():
    u = current_user()
    sql = """
        SELECT a.*, c.name AS customer_name
        FROM accounts a
        INNER JOIN customers c ON a.customer_id = c.customer_id
        {where}
        ORDER BY a.account_id
    """
    if u['role'] == 'customer':
        rows = db_query(sql.format(where="WHERE a.customer_id=%s"),
                        (u['customer_id'],), fetch="all")
    else:
        rows = db_query(sql.format(where=""), fetch="all")
    return jsonify(rows)


@app.route('/accounts/<int:aid>', methods=['GET'])
@require_login
def get_account(aid):
    sql = """
        SELECT a.*, c.name AS customer_name
        FROM accounts a INNER JOIN customers c ON a.customer_id=c.customer_id
        WHERE a.account_id=%s
    """
    row = db_query(sql, (aid,), fetch="one")
    if not row: return jsonify({"error": "Not found"}), 404
    u = current_user()
    if u['role'] == 'customer' and row['customer_id'] != u['customer_id']:
        return jsonify({"error": "Access denied"}), 403
    return jsonify(row)


@app.route('/accounts', methods=['POST'])
@require_role('admin')
def add_account():
    d = request.json

    # Validate required fields
    for field in ['customer_id', 'account_number']:
        if field not in d or not d[field]:
            return jsonify({"error": f"Missing required field: {field}"}), 400

    # Check if customer exists
    customer = db_query("SELECT customer_id FROM customers WHERE customer_id=%s",
                       (d['customer_id'],), fetch="one")
    if not customer:
        return jsonify({"error": "Customer not found"}), 404

    new_id = db_query(
        "INSERT INTO accounts (customer_id,account_number,balance,account_type,status) VALUES (%s,%s,%s,%s,%s)",
        (d['customer_id'], d['account_number'],
         d.get('balance', 0), d.get('account_type', 'SAVINGS'), 'ACTIVE'),
        commit=True)
    return jsonify({"message": "Account created", "account_id": new_id}), 201


@app.route('/accounts/<int:aid>/unblock', methods=['PUT'])
@require_role('admin')
def unblock_account(aid):
    db_query("UPDATE accounts SET status='ACTIVE' WHERE account_id=%s", (aid,), commit=True)
    return jsonify({"message": f"Account {aid} reactivated"})


@app.route('/accounts/<int:aid>', methods=['DELETE'])
@require_role('admin')
def delete_account(aid):
    acc = db_query("SELECT account_id FROM accounts WHERE account_id=%s", (aid,), fetch="one")
    if not acc:
        return jsonify({"error": "Account not found"}), 404
    db_query("DELETE FROM accounts WHERE account_id=%s", (aid,), commit=True)
    return jsonify({"message": "Account deleted"})


# Account transaction history
@app.route('/api/account-history/<int:aid>', methods=['GET'])
@require_login
def account_history(aid):
    u = current_user()
    # Check ownership for customer role
    if u['role'] == 'customer':
        acc = db_query("SELECT customer_id FROM accounts WHERE account_id=%s", (aid,), fetch="one")
        if not acc or acc['customer_id'] != u['customer_id']:
            return jsonify({"error": "Access denied"}), 403

    rows = db_query("""
        SELECT t.*, fl.reason AS fraud_reason
        FROM transactions t
        LEFT JOIN fraud_logs fl ON t.transaction_id = fl.transaction_id
        WHERE t.account_id=%s
        ORDER BY t.transaction_date DESC
    """, (aid,), fetch="all")
    return jsonify(rows or [])


# ══════════════════════════════════════════════════════════════
# BLOCKED MERCHANTS
# ══════════════════════════════════════════════════════════════

@app.route('/blocked-merchants', methods=['GET'])
@require_login
def get_blocked_merchants():
    return jsonify(db_query("SELECT * FROM blocked_merchants ORDER BY merchant_id", fetch="all"))


@app.route('/blocked-merchants', methods=['POST'])
@require_role('admin')
def add_blocked_merchant():
    d = request.json

    # Validate required fields
    merchant_name = d.get('merchant_name', '').strip()
    if not merchant_name:
        return jsonify({"error": "Merchant name is required"}), 400

    new_id = db_query(
        "INSERT INTO blocked_merchants (merchant_name,reason) VALUES (%s,%s)",
        (merchant_name, d.get('reason', '').strip() or None), commit=True)
    return jsonify({"message": "Merchant blocked", "merchant_id": new_id}), 201


@app.route('/blocked-merchants/<int:mid>', methods=['DELETE'])
@require_role('admin')
def remove_blocked_merchant(mid):
    db_query("DELETE FROM blocked_merchants WHERE merchant_id=%s", (mid,), commit=True)
    return jsonify({"message": "Merchant unblocked"})


# ══════════════════════════════════════════════════════════════
# TRANSACTIONS
# ══════════════════════════════════════════════════════════════

@app.route('/transactions', methods=['GET'])
@require_login
def get_transactions():
    u      = current_user()
    status = request.args.get('status')
    sql    = """
        SELECT t.*, c.name AS customer_name, a.account_number, fl.reason AS fraud_reason
        FROM transactions t
        INNER JOIN accounts  a  ON t.account_id  = a.account_id
        INNER JOIN customers c  ON a.customer_id = c.customer_id
        LEFT  JOIN fraud_logs fl ON t.transaction_id = fl.transaction_id
        {where}
        ORDER BY t.transaction_date DESC
    """
    conditions = []
    params     = []

    if u['role'] == 'customer':
        conditions.append("a.customer_id=%s")
        params.append(u['customer_id'])
    if status:
        conditions.append("t.status=%s")
        params.append(status.upper())

    where = ("WHERE " + " AND ".join(conditions)) if conditions else ""
    rows  = db_query(sql.format(where=where), tuple(params), fetch="all")
    return jsonify(rows or [])


@app.route('/transactions/<int:tid>', methods=['GET'])
@require_login
def get_transaction(tid):
    row = db_query("""
        SELECT t.*, c.name AS customer_name, a.account_number
        FROM transactions t
        INNER JOIN accounts  a ON t.account_id  = a.account_id
        INNER JOIN customers c ON a.customer_id = c.customer_id
        WHERE t.transaction_id=%s
    """, (tid,), fetch="one")
    if not row: return jsonify({"error": "Not found"}), 404
    return jsonify(row)


@app.route('/transactions', methods=['POST'])
@require_login
def add_transaction():
    d = request.json
    for field in ['account_number', 'transaction_type', 'amount']:
        if field not in d:
            return jsonify({"error": f"Missing: {field}"}), 400

    # Validate Account Existence
    acc = db_query("SELECT account_id, customer_id FROM accounts WHERE account_number=%s",
                   (d['account_number'],), fetch="one")
    if not acc:
        return jsonify({"error": "Invalid Account Number: Account does not exist."}), 404
    
    account_id = acc['account_id']

    # Customer can only transact on own accounts
    u = current_user()
    if u['role'] == 'customer':
        if acc['customer_id'] != u['customer_id']:
            return jsonify({"error": "Access denied: This account does not belong to you."}), 403

    ist = datetime.timezone(datetime.timedelta(hours=5, minutes=30))
    now_ist = datetime.datetime.now(ist).strftime('%Y-%m-%d %H:%M:%S')
    
    new_id = db_query(
        "INSERT INTO transactions (account_id,transaction_type,amount,merchant_name,location,description,transaction_date) VALUES (%s,%s,%s,%s,%s,%s,%s)",
        (account_id, d['transaction_type'].upper(), d['amount'],
         d.get('merchant_name'), d.get('location'), d.get('description'), now_ist),
        commit=True)

    txn = db_query("SELECT * FROM transactions WHERE transaction_id=%s", (new_id,), fetch="one")
    msg = {
        "NORMAL":  "Transaction processed successfully.",
        "FLAGGED": "Transaction flagged for fraud review.",
        "FAILED":  "Transaction failed — insufficient balance or account blocked."
    }.get(txn["status"], "Recorded.")
    return jsonify({"message": msg, "transaction_id": new_id, "status": txn["status"]}), 201


@app.route('/transactions/<int:tid>', methods=['DELETE'])
@require_role('admin')
def delete_transaction(tid):
    txn = db_query("SELECT transaction_id FROM transactions WHERE transaction_id=%s", (tid,), fetch="one")
    if not txn:
        return jsonify({"error": "Transaction not found"}), 404
    db_query("DELETE FROM transactions WHERE transaction_id=%s", (tid,), commit=True)
    return jsonify({"message": "Transaction deleted"})


# ══════════════════════════════════════════════════════════════
# FRAUD LOGS
# ══════════════════════════════════════════════════════════════

@app.route('/fraud-logs', methods=['GET'])
@require_role('admin', 'investigator')
def get_fraud_logs():
    return jsonify(db_query("SELECT fraud_id AS log_id, transaction_id, reason, created_at FROM fraud_logs ORDER BY created_at DESC", fetch="all"))


# Unassigned fraud logs (no investigation opened yet)
@app.route('/fraud-logs/unassigned', methods=['GET'])
@require_role('admin', 'investigator')
def get_unassigned_fraud_logs():
    rows = db_query("""
        SELECT fl.transaction_id, fl.fraud_id AS log_id, fl.reason, fl.created_at,
               t.amount, t.transaction_type, t.merchant_name, t.location,
               c.name AS customer_name, a.account_number
        FROM fraud_logs fl
        INNER JOIN transactions t  ON fl.transaction_id = t.transaction_id
        INNER JOIN accounts     a  ON t.account_id       = a.account_id
        INNER JOIN customers    c  ON a.customer_id      = c.customer_id
        WHERE fl.transaction_id NOT IN (
            SELECT transaction_id FROM fraud_investigations
        )
        ORDER BY fl.created_at DESC
    """, fetch="all")
    return jsonify(rows or [])


# Customer's own fraud alerts
@app.route('/my-fraud-alerts', methods=['GET'])
@require_role('customer')
def my_fraud_alerts():
    u    = current_user()
    rows = db_query("""
        SELECT t.transaction_id, t.amount, t.transaction_type,
               t.merchant_name, t.location, t.transaction_date,
               fl.reason AS fraud_reason, a.account_number
        FROM transactions t
        INNER JOIN accounts   a  ON t.account_id  = a.account_id
        INNER JOIN fraud_logs fl ON t.transaction_id = fl.transaction_id
        WHERE a.customer_id = %s AND t.status = 'FLAGGED'
        ORDER BY t.transaction_date DESC
    """, (u['customer_id'],), fetch="all")
    return jsonify(rows or [])


# ══════════════════════════════════════════════════════════════
# FRAUD INVESTIGATIONS
# ══════════════════════════════════════════════════════════════

_INV_SELECT = """
    SELECT fi.*, t.amount, t.transaction_type, t.merchant_name, t.location,
           fl.reason AS fraud_reason,
           c.name AS customer_name, a.account_number
    FROM fraud_investigations fi
    INNER JOIN transactions t  ON fi.transaction_id = t.transaction_id
    INNER JOIN accounts     a  ON t.account_id      = a.account_id
    INNER JOIN customers    c  ON a.customer_id     = c.customer_id
    LEFT  JOIN fraud_logs   fl ON fi.transaction_id = fl.transaction_id
"""


@app.route('/investigations', methods=['GET'])
@require_role('admin', 'investigator')
def get_investigations():
    status = request.args.get('status')
    if status:
        rows = db_query(_INV_SELECT + " WHERE fi.investigation_status=%s ORDER BY fi.created_at DESC",
                        (status.upper(),), fetch="all")
    else:
        rows = db_query(_INV_SELECT + " ORDER BY fi.created_at DESC", fetch="all")
    return jsonify(rows or [])


@app.route('/investigations/<int:iid>', methods=['GET'])
@require_role('admin', 'investigator')
def get_investigation(iid):
    row = db_query(_INV_SELECT + " WHERE fi.investigation_id=%s", (iid,), fetch="one")
    return jsonify(row) if row else (jsonify({"error": "Not found"}), 404)


@app.route('/investigations', methods=['POST'])
@require_role('admin', 'investigator')
def create_investigation():
    d = request.json
    if 'transaction_id' not in d:
        return jsonify({"error": "transaction_id required"}), 400
    txn = db_query("SELECT status FROM transactions WHERE transaction_id=%s",
                   (d['transaction_id'],), fetch="one")
    if not txn:
        return jsonify({"error": "Transaction not found"}), 404
    if txn['status'] != 'FLAGGED':
        return jsonify({"error": "Only FLAGGED transactions can be investigated"}), 400
    new_id = db_query(
        "INSERT INTO fraud_investigations (transaction_id,investigator_name,investigation_status,notes) VALUES (%s,%s,'PENDING',%s)",
        (d['transaction_id'], d.get('investigator_name'), d.get('notes')),
        commit=True)
    return jsonify({"message": "Investigation created", "investigation_id": new_id}), 201


@app.route('/investigations/<int:iid>', methods=['PUT'])
@require_role('admin', 'investigator')
def update_investigation(iid):
    d = request.json
    conn = cursor = None
    try:
        conn = get_connection()
        cursor = conn.cursor(dictionary=True)

        # Collect updates dynamically - handle None vs empty string properly
        investigation_status = (d.get('investigation_status') or '').strip().upper()
        investigator_name = (d.get('investigator_name') or '').strip()
        notes = (d.get('notes') or '').strip()

        # Build UPDATE conditionally - only update non-empty fields
        sql_parts = []
        params = []

        if investigation_status:
            sql_parts.append("investigation_status = %s")
            params.append(investigation_status)

        if investigator_name:
            sql_parts.append("investigator_name = %s")
            params.append(investigator_name)

        if notes:
            sql_parts.append("notes = %s")
            params.append(notes)

        # Execute update if there are fields to update
        if sql_parts:
            params.append(iid)
            sql = "UPDATE fraud_investigations SET " + ", ".join(sql_parts) + " WHERE investigation_id = %s"
            cursor.execute(sql, tuple(params))
            conn.commit()

        return jsonify({"message": "Investigation updated"})
    except Error as e:
        if conn:
            conn.rollback()
        return jsonify({"error": str(e)}), 500
    except Exception as e:
        if conn:
            conn.rollback()
        return jsonify({"error": f"Server error: {str(e)}"}), 500
    finally:
        if cursor:
            cursor.close()
        if conn:
            conn.close()


@app.route('/investigations/<int:iid>', methods=['DELETE'])
@require_role('admin')
def delete_investigation(iid):
    db_query("DELETE FROM fraud_investigations WHERE investigation_id=%s", (iid,), commit=True)
    return jsonify({"message": "Investigation deleted"})


# ══════════════════════════════════════════════════════════════
# INVESTIGATORS LIST (for dropdown)
# ══════════════════════════════════════════════════════════════

@app.route('/investigators', methods=['GET'])
@require_role('admin', 'investigator')
def get_investigators():
    rows = db_query(
        "SELECT user_id, username FROM users WHERE role='investigator' ORDER BY username",
        fetch="all")
    return jsonify(rows or [])


# ══════════════════════════════════════════════════════════════
# VIEWS / ANALYTICS
# ══════════════════════════════════════════════════════════════

@app.route('/views/flagged-transactions', methods=['GET'])
@require_role('admin', 'investigator')
def view_flagged_transactions():
    return jsonify(db_query("SELECT * FROM flagged_transactions_view", fetch="all"))


@app.route('/views/customer-summary', methods=['GET'])
@require_role('admin')
def view_customer_summary():
    return jsonify(db_query("SELECT * FROM customer_account_summary", fetch="all"))


@app.route('/views/transaction-stats', methods=['GET'])
@require_role('admin')
def view_transaction_stats():
    return jsonify(db_query("SELECT * FROM transaction_statistics", fetch="all"))


@app.route('/reports/fraud-summary', methods=['GET'])
@require_role('admin')
def fraud_summary_report():
    conn = cursor = None
    try:
        conn   = get_connection()
        cursor = conn.cursor(dictionary=True)
        cursor.callproc("generate_fraud_summary")
        results = [rs.fetchall() for rs in cursor.stored_results()]
        return jsonify({
            "fraud_records": results[0] if results else [],
            "summary":       results[1] if len(results) > 1 else []
        })
    except Error as e:
        return jsonify({"error": str(e)}), 500
    finally:
        if cursor: cursor.close()
        if conn:   conn.close()


# ══════════════════════════════════════════════════════════════
# ERROR HANDLERS
# ══════════════════════════════════════════════════════════════

@app.errorhandler(404)
def not_found(e):
    return jsonify({"error": "Endpoint not found"}), 404

@app.errorhandler(500)
def server_error(e):
    return jsonify({"error": "Internal server error", "detail": str(e)}), 500


# ══════════════════════════════════════════════════════════════
# ENTRY POINT
# ══════════════════════════════════════════════════════════════

def open_browser():
    time.sleep(1.2)
    webbrowser.open("http://localhost:5000")

if __name__ == "__main__":
    print("\n" + "=" * 52)
    print("  FraudShield v2 — Banking Fraud Detection")
    print("=" * 52)
    print("  URL   :  http://localhost:5000")
    print("=" * 52 + "\n")
    threading.Thread(target=open_browser, daemon=True).start()
    app.run(debug=True, host="0.0.0.0", port=5000)