-- ============================================================================
-- DBMS Mini Project: Rule-Based Banking Fraud Detection System (v2)
-- ============================================================================

DROP DATABASE IF EXISTS fraud_detection_db;
CREATE DATABASE fraud_detection_db;
USE fraud_detection_db;

-- ============================================================================
-- TABLE 1: CUSTOMERS
-- ============================================================================
CREATE TABLE customers (
    customer_id   INT AUTO_INCREMENT PRIMARY KEY,
    name          VARCHAR(100) NOT NULL,
    email         VARCHAR(100) NOT NULL UNIQUE,
    street        VARCHAR(200),
    city          VARCHAR(100),
    state         VARCHAR(100),
    created_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- TABLE 2: CUSTOMER_PHONES  (1-to-many with customers)
-- ============================================================================
CREATE TABLE customer_phones (
    phone_id      INT AUTO_INCREMENT PRIMARY KEY,
    customer_id   INT NOT NULL,
    phone_number  VARCHAR(15) NOT NULL,
    phone_type    ENUM('MOBILE','HOME','OFFICE') DEFAULT 'MOBILE',
    CONSTRAINT fk_customer_phone
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================================
-- TABLE 3: ACCOUNTS
-- ============================================================================
CREATE TABLE accounts (
    account_id     INT AUTO_INCREMENT PRIMARY KEY,
    customer_id    INT NOT NULL,
    account_number VARCHAR(20) NOT NULL UNIQUE,
    balance        DECIMAL(15,2) NOT NULL DEFAULT 0.00,
    account_type   ENUM('SAVINGS','CURRENT') NOT NULL DEFAULT 'SAVINGS',
    status         ENUM('ACTIVE','INACTIVE','BLOCKED') NOT NULL DEFAULT 'ACTIVE',
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_account_customer
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT chk_balance CHECK (balance >= 0)
);

-- ============================================================================
-- TABLE 4: BLOCKED_MERCHANTS
-- ============================================================================
CREATE TABLE blocked_merchants (
    merchant_id   INT AUTO_INCREMENT PRIMARY KEY,
    merchant_name VARCHAR(100) NOT NULL UNIQUE,
    reason        VARCHAR(200),
    blocked_at    TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- ============================================================================
-- TABLE 5: TRANSACTIONS
-- status: NORMAL | FLAGGED | FAILED
-- location added for location-based fraud detection
-- ============================================================================
CREATE TABLE transactions (
    transaction_id   INT AUTO_INCREMENT PRIMARY KEY,
    account_id       INT NOT NULL,
    transaction_type ENUM('DEBIT','CREDIT') NOT NULL,
    amount           DECIMAL(15,2) NOT NULL,
    merchant_name    VARCHAR(100),
    location         VARCHAR(100),
    transaction_date TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    status           ENUM('NORMAL','FLAGGED','FAILED') DEFAULT 'NORMAL',
    description      VARCHAR(200),
    CONSTRAINT fk_txn_account
        FOREIGN KEY (account_id) REFERENCES accounts(account_id)
        ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT chk_amount CHECK (amount > 0)
);

-- ============================================================================
-- TABLE 6: FRAUD_LOGS  (weak entity)
-- ============================================================================
CREATE TABLE fraud_logs (
    transaction_id INT NOT NULL,
    fraud_id       INT NOT NULL,
    reason         VARCHAR(300) NOT NULL,
    created_at     TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (transaction_id, fraud_id),
    CONSTRAINT fk_fraud_txn
        FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================================
-- TABLE 7: FRAUD_INVESTIGATIONS
-- ============================================================================
CREATE TABLE fraud_investigations (
    investigation_id     INT AUTO_INCREMENT PRIMARY KEY,
    transaction_id       INT NOT NULL,
    investigator_name    VARCHAR(100),
    investigation_status ENUM('PENDING','UNDER_REVIEW','RESOLVED','FALSE_ALARM')
                         NOT NULL DEFAULT 'PENDING',
    notes                TEXT,
    created_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    CONSTRAINT fk_inv_txn
        FOREIGN KEY (transaction_id) REFERENCES transactions(transaction_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================================
-- TABLE 8: USERS  (role-based login)
-- password = username (plain text, demo only — not for production)
-- roles: admin | investigator | customer
-- ============================================================================
CREATE TABLE users (
    user_id     INT AUTO_INCREMENT PRIMARY KEY,
    username    VARCHAR(100) NOT NULL UNIQUE,
    password    VARCHAR(100) NOT NULL,
    role        ENUM('admin','investigator','customer') NOT NULL DEFAULT 'customer',
    customer_id INT DEFAULT NULL,   -- NULL for admin/investigator; linked for customer
    created_at  TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT fk_user_customer
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id)
        ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================================
-- TRIGGER 1: FRAUD DETECTION  (BEFORE INSERT on transactions)
-- Rules:
--   R0. Account BLOCKED          → FAILED
--   R1. DEBIT > balance          → FAILED  (not fraud)
--   R2. Amount > ₹50,000         → FLAGGED
--   R3. Blocked merchant         → FLAGGED
--   R4. ≥3 txns in 2 minutes     → FLAGGED
--   R5. Daily DEBIT > ₹1,00,000  → FLAGGED
--   R6. Location change in 10min → FLAGGED
-- ============================================================================
DELIMITER $$

CREATE TRIGGER fraud_detection_trigger
BEFORE INSERT ON transactions
FOR EACH ROW
BEGIN
    DECLARE v_balance        DECIMAL(15,2);
    DECLARE v_acc_status     VARCHAR(20);
    DECLARE v_blocked        INT DEFAULT 0;
    DECLARE v_rapid          INT DEFAULT 0;
    DECLARE v_daily          DECIMAL(15,2) DEFAULT 0.00;
    DECLARE v_last_loc       VARCHAR(100);
    DECLARE v_loc_count      INT DEFAULT 0;
    DECLARE v_reason         VARCHAR(300) DEFAULT '';
    DECLARE threshold_amt    DECIMAL(15,2) DEFAULT 50000.00;
    DECLARE daily_limit      DECIMAL(15,2) DEFAULT 100000.00;

    SELECT balance, status INTO v_balance, v_acc_status
    FROM accounts WHERE account_id = NEW.account_id;

    -- R0: Blocked account
    IF v_acc_status = 'BLOCKED' THEN
        SET NEW.status = 'FAILED';

    -- R1: Insufficient balance
    ELSEIF NEW.transaction_type = 'DEBIT' AND NEW.amount > v_balance THEN
        SET NEW.status = 'FAILED';

    ELSE
        -- R2: High-value
        IF NEW.amount > threshold_amt THEN
            SET v_reason = CONCAT(v_reason, 'High-value transaction (₹', NEW.amount, ' > ₹', threshold_amt, '). ');
            SET NEW.status = 'FLAGGED';
        END IF;

        -- R3: Blocked merchant
        IF NEW.transaction_type = 'DEBIT' AND NEW.merchant_name IS NOT NULL THEN
            SELECT COUNT(*) INTO v_blocked FROM blocked_merchants
            WHERE merchant_name = NEW.merchant_name;
            IF v_blocked > 0 THEN
                SET v_reason = CONCAT(v_reason, 'Transaction with blocked merchant: ', NEW.merchant_name, '. ');
                SET NEW.status = 'FLAGGED';
            END IF;
        END IF;

        -- R4: Rapid transactions (≥3 in last 2 minutes)
        SELECT COUNT(*) INTO v_rapid FROM transactions
        WHERE account_id = NEW.account_id
          AND transaction_date >= (NOW() - INTERVAL 2 MINUTE);
        IF v_rapid >= 3 THEN
            SET v_reason = CONCAT(v_reason, 'Multiple transactions detected in short time window. ');
            SET NEW.status = 'FLAGGED';
        END IF;

        -- R5: Daily debit limit
        IF NEW.transaction_type = 'DEBIT' THEN
            SELECT COALESCE(SUM(amount), 0) INTO v_daily FROM transactions
            WHERE account_id = NEW.account_id
              AND transaction_type = 'DEBIT'
              AND status != 'FAILED'
              AND DATE(transaction_date) = CURDATE();
            IF (v_daily + NEW.amount) > daily_limit THEN
                SET v_reason = CONCAT(v_reason, 'Daily transaction limit exceeded. ');
                SET NEW.status = 'FLAGGED';
            END IF;
        END IF;

        -- R6: Location change within 10 minutes
        IF NEW.location IS NOT NULL AND NEW.location != '' THEN
            SELECT COUNT(*) INTO v_loc_count FROM transactions
            WHERE account_id = NEW.account_id
              AND location IS NOT NULL
              AND location != NEW.location
              AND transaction_date >= (NOW() - INTERVAL 10 MINUTE);
            IF v_loc_count > 0 THEN
                SET v_reason = CONCAT(v_reason, 'Suspicious location change detected. ');
                SET NEW.status = 'FLAGGED';
            END IF;
        END IF;

        IF v_reason = '' THEN
            SET NEW.status = 'NORMAL';
        END IF;
    END IF;
END$$

DELIMITER ;

-- ============================================================================
-- TRIGGER 2: LOG FRAUD  (AFTER INSERT on transactions)
-- ============================================================================
DELIMITER $$

CREATE TRIGGER log_fraud_trigger
AFTER INSERT ON transactions
FOR EACH ROW
BEGIN
    DECLARE v_reason      VARCHAR(300) DEFAULT '';
    DECLARE v_balance     DECIMAL(15,2);
    DECLARE v_blocked     INT DEFAULT 0;
    DECLARE v_rapid       INT DEFAULT 0;
    DECLARE v_daily       DECIMAL(15,2) DEFAULT 0.00;
    DECLARE v_loc_count   INT DEFAULT 0;
    DECLARE v_next_id     INT DEFAULT 1;
    DECLARE v_flagged_24h INT DEFAULT 0;
    DECLARE threshold_amt DECIMAL(15,2) DEFAULT 50000.00;
    DECLARE daily_limit   DECIMAL(15,2) DEFAULT 100000.00;

    IF NEW.status = 'FLAGGED' THEN

        SELECT balance INTO v_balance FROM accounts WHERE account_id = NEW.account_id;

        IF NEW.amount > threshold_amt THEN
            SET v_reason = CONCAT(v_reason, 'High-value transaction (₹', NEW.amount, ' > ₹', threshold_amt, '). ');
        END IF;

        IF NEW.transaction_type = 'DEBIT' AND NEW.merchant_name IS NOT NULL THEN
            SELECT COUNT(*) INTO v_blocked FROM blocked_merchants WHERE merchant_name = NEW.merchant_name;
            IF v_blocked > 0 THEN
                SET v_reason = CONCAT(v_reason, 'Transaction with blocked merchant: ', NEW.merchant_name, '. ');
            END IF;
        END IF;

        SELECT COUNT(*) INTO v_rapid FROM transactions
        WHERE account_id = NEW.account_id
          AND transaction_id != NEW.transaction_id
          AND transaction_date >= (NOW() - INTERVAL 2 MINUTE);
        IF v_rapid >= 3 THEN
            SET v_reason = CONCAT(v_reason, 'Multiple transactions detected in short time window. ');
        END IF;

        IF NEW.transaction_type = 'DEBIT' THEN
            SELECT COALESCE(SUM(amount), 0) INTO v_daily FROM transactions
            WHERE account_id = NEW.account_id
              AND transaction_id != NEW.transaction_id
              AND transaction_type = 'DEBIT'
              AND status != 'FAILED'
              AND DATE(transaction_date) = CURDATE();
            IF (v_daily + NEW.amount) > daily_limit THEN
                SET v_reason = CONCAT(v_reason, 'Daily transaction limit exceeded. ');
            END IF;
        END IF;

        IF NEW.location IS NOT NULL AND NEW.location != '' THEN
            SELECT COUNT(*) INTO v_loc_count FROM transactions
            WHERE account_id = NEW.account_id
              AND transaction_id != NEW.transaction_id
              AND location IS NOT NULL
              AND location != NEW.location
              AND transaction_date >= (NOW() - INTERVAL 10 MINUTE);
            IF v_loc_count > 0 THEN
                SET v_reason = CONCAT(v_reason, 'Suspicious location change detected. ');
            END IF;
        END IF;

        SELECT COALESCE(MAX(fraud_id), 0) + 1 INTO v_next_id
        FROM fraud_logs WHERE transaction_id = NEW.transaction_id;

        INSERT INTO fraud_logs (transaction_id, fraud_id, reason)
        VALUES (NEW.transaction_id, v_next_id, v_reason);

        -- Auto-freeze: >3 FLAGGED in 24h
        SELECT COUNT(*) INTO v_flagged_24h FROM transactions
        WHERE account_id = NEW.account_id
          AND status = 'FLAGGED'
          AND transaction_date >= (NOW() - INTERVAL 24 HOUR);

        IF v_flagged_24h > 3 THEN
            UPDATE accounts SET status = 'BLOCKED' WHERE account_id = NEW.account_id;
        END IF;

    END IF;
END$$

DELIMITER ;

-- ============================================================================
-- TRIGGER 3: UPDATE BALANCE  (AFTER INSERT — only for NORMAL)
-- ============================================================================
DELIMITER $$

CREATE TRIGGER update_balance_trigger
AFTER INSERT ON transactions
FOR EACH ROW
BEGIN
    IF NEW.status = 'NORMAL' THEN
        IF NEW.transaction_type = 'CREDIT' THEN
            UPDATE accounts SET balance = balance + NEW.amount WHERE account_id = NEW.account_id;
        ELSE
            UPDATE accounts SET balance = balance - NEW.amount WHERE account_id = NEW.account_id;
        END IF;
    END IF;
END$$

DELIMITER ;

-- ============================================================================
-- VIEWS
-- ============================================================================

-- Flagged transactions with customer + fraud reason
CREATE VIEW flagged_transactions_view AS
SELECT
    t.transaction_id, c.customer_id, c.name AS customer_name,
    a.account_number, t.transaction_type, t.amount,
    t.merchant_name, t.location, t.transaction_date, t.status,
    f.reason AS fraud_reason
FROM transactions t
INNER JOIN accounts  a ON t.account_id  = a.account_id
INNER JOIN customers c ON a.customer_id = c.customer_id
LEFT  JOIN fraud_logs f ON t.transaction_id = f.transaction_id
WHERE t.status = 'FLAGGED'
ORDER BY t.transaction_date DESC;

-- Customer account summary
CREATE VIEW customer_account_summary AS
SELECT
    c.customer_id, c.name, c.email,
    COUNT(a.account_id)  AS total_accounts,
    SUM(a.balance)        AS total_balance
FROM customers c
LEFT JOIN accounts a ON c.customer_id = a.customer_id
GROUP BY c.customer_id, c.name, c.email;

-- Transaction statistics per account
CREATE VIEW transaction_statistics AS
SELECT
    a.account_id, a.account_number, c.name AS customer_name,
    COUNT(t.transaction_id) AS total_transactions,
    SUM(CASE WHEN t.transaction_type='CREDIT' THEN t.amount ELSE 0 END) AS total_credits,
    SUM(CASE WHEN t.transaction_type='DEBIT'  THEN t.amount ELSE 0 END) AS total_debits,
    SUM(CASE WHEN t.status='FLAGGED' THEN 1 ELSE 0 END) AS flagged_count,
    SUM(CASE WHEN t.status='FAILED'  THEN 1 ELSE 0 END) AS failed_count
FROM accounts a
INNER JOIN customers    c ON a.customer_id = c.customer_id
LEFT  JOIN transactions t ON a.account_id  = t.account_id
GROUP BY a.account_id, a.account_number, c.name;

-- Full customer transaction history
CREATE VIEW customer_transaction_history AS
SELECT
    c.customer_id, c.name AS customer_name,
    a.account_number, a.account_id,
    t.transaction_id, t.transaction_type, t.amount,
    t.merchant_name, t.location, t.transaction_date, t.status, t.description
FROM customers    c
INNER JOIN accounts     a ON c.customer_id  = a.customer_id
INNER JOIN transactions t ON a.account_id   = t.account_id
ORDER BY t.transaction_date DESC;

-- ============================================================================
-- STORED PROCEDURE: FRAUD SUMMARY (cursor demo)
-- ============================================================================
DELIMITER $$

CREATE PROCEDURE generate_fraud_summary()
BEGIN
    DECLARE done  INT DEFAULT FALSE;
    DECLARE v_fraud_id INT; DECLARE v_txn_id INT;
    DECLARE v_reason VARCHAR(300); DECLARE v_name VARCHAR(100);
    DECLARE v_amount DECIMAL(15,2); DECLARE fraud_count INT DEFAULT 0;

    DECLARE fraud_cursor CURSOR FOR
        SELECT f.fraud_id, f.transaction_id, f.reason, c.name, t.amount
        FROM fraud_logs f
        INNER JOIN transactions t ON f.transaction_id = t.transaction_id
        INNER JOIN accounts     a ON t.account_id     = a.account_id
        INNER JOIN customers    c ON a.customer_id    = c.customer_id
        ORDER BY f.created_at DESC;

    DECLARE CONTINUE HANDLER FOR NOT FOUND SET done = TRUE;

    DROP TEMPORARY TABLE IF EXISTS fraud_summary_temp;
    CREATE TEMPORARY TABLE fraud_summary_temp (
        fraud_id INT, transaction_id INT,
        customer_name VARCHAR(100), amount DECIMAL(15,2), reason VARCHAR(300)
    );

    OPEN fraud_cursor;
    read_loop: LOOP
        FETCH fraud_cursor INTO v_fraud_id, v_txn_id, v_reason, v_name, v_amount;
        IF done THEN LEAVE read_loop; END IF;
        SET fraud_count = fraud_count + 1;
        INSERT INTO fraud_summary_temp VALUES (v_fraud_id, v_txn_id, v_name, v_amount, v_reason);
    END LOOP;
    CLOSE fraud_cursor;

    SELECT fraud_id, transaction_id, customer_name,
           CONCAT('₹', FORMAT(amount,2)) AS amount, reason
    FROM fraud_summary_temp;
    SELECT CONCAT('Total Fraud Cases: ', fraud_count) AS summary;
    DROP TEMPORARY TABLE IF EXISTS fraud_summary_temp;
END$$

DELIMITER ;

-- ============================================================================
-- SAMPLE DATA
-- ============================================================================

INSERT INTO customers (name,email,street,city,state) VALUES
('Rajesh Kumar',  'rajesh.kumar@email.com',  'MG Road, Andheri',         'Mumbai',    'Maharashtra'),
('Priya Sharma',  'priya.sharma@email.com',  'Connaught Place',           'Delhi',     'Delhi'),
('Amit Patel',    'amit.patel@email.com',    'CG Road',                   'Ahmedabad', 'Gujarat'),
('Sneha Reddy',   'sneha.reddy@email.com',   'Hitech City, Madhapur',     'Hyderabad', 'Telangana'),
('Vikram Singh',  'vikram.singh@email.com',  'Indiranagar 100 Feet Road', 'Bangalore', 'Karnataka');

INSERT INTO customer_phones (customer_id,phone_number,phone_type) VALUES
(1,'9876543210','MOBILE'),(1,'0222345678','HOME'),
(2,'9876543211','MOBILE'),
(3,'9876543212','MOBILE'),(3,'0797654321','OFFICE'),
(4,'9876543213','MOBILE'),
(5,'9876543214','MOBILE');

INSERT INTO accounts (customer_id,account_number,balance,account_type,status) VALUES
(1,'ACC1001',175000.00,'SAVINGS','ACTIVE'),
(2,'ACC1002',220000.00,'CURRENT','ACTIVE'),
(3,'ACC1003', 45000.00,'SAVINGS','ACTIVE'),
(4,'ACC1004', 90000.00,'SAVINGS','ACTIVE'),
(5,'ACC1005', 30000.00,'CURRENT','ACTIVE');

INSERT INTO blocked_merchants (merchant_name,reason) VALUES
('Suspicious Electronics Store','Multiple fraud complaints'),
('Fake Online Store','Scam website'),
('Unauthorized Dealer','Illegal operations');

-- Users: password = username (plain text, demo only)
INSERT INTO users (username,password,role,customer_id) VALUES
('admin',       'admin',        'admin',        NULL),
('Anita Verma', 'Anita Verma',  'investigator', NULL),
('Rohan Mehta', 'Rohan Mehta',  'investigator', NULL),
('Rajesh Kumar','Rajesh Kumar', 'customer',     1),
('Priya Sharma','Priya Sharma', 'customer',     2),
('Amit Patel',  'Amit Patel',   'customer',     3),
('Sneha Reddy', 'Sneha Reddy',  'customer',     4),
('Vikram Singh','Vikram Singh', 'customer',     5);

-- Normal transactions
INSERT INTO transactions (account_id,transaction_type,amount,merchant_name,location,description) VALUES
(1,'CREDIT',25000.00,NULL,'Mumbai','Salary credit'),
(2,'DEBIT',5000.00,'Amazon','Delhi','Online shopping'),
(3,'CREDIT',10000.00,NULL,'Ahmedabad','Freelance payment');

-- Flagged: high-value
INSERT INTO transactions (account_id,transaction_type,amount,merchant_name,location,description) VALUES
(1,'DEBIT',60000.00,'Luxury Car Showroom','Mumbai','Vehicle purchase');

-- Flagged: blocked merchant
INSERT INTO transactions (account_id,transaction_type,amount,merchant_name,location,description) VALUES
(2,'DEBIT',15000.00,'Suspicious Electronics Store','Delhi','Electronics purchase');

-- Failed: insufficient balance
INSERT INTO transactions (account_id,transaction_type,amount,merchant_name,location,description) VALUES
(5,'DEBIT',40000.00,'Real Estate Agency','Bangalore','Property booking');

-- Sample investigations
INSERT INTO fraud_investigations (transaction_id,investigator_name,investigation_status,notes) VALUES
(4,'Anita Verma','UNDER_REVIEW','High-value car purchase — verifying ownership docs'),
(5,'Rohan Mehta','PENDING','Blocked merchant transaction — awaiting customer response');