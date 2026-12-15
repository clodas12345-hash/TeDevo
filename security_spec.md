# Security Specification - TeDevo Firestore Rules

## 1. Data Invariants
1. A debt document cannot be created with non-numeric or negative amounts.
2. A debt document must strictly identify the creditorPhone, debtorPhone, and creatorPhone.
3. A user profile cannot be updated with an invalid phone or ID.
4. APK updates can only be broadcast by administrator phone 11953292570.
5. Payments must have a positive numeric amount.
6. Notifications must contain valid recipientPhone and senderPhone strings.
7. Path IDs must be valid identifiers matching `^[a-zA-Z0-9_\-]+$`.
8. No arbitrary ghost fields or unbounded payload injections are permitted.
9. Timestamps and string values must be bounded in length to prevent resource exhaustion.
10. Subcollection and root collection writes must enforce rigorous key validation.

## 2. The Dirty Dozen Payloads (Designed to Fail)
1. **Negative Debt Amount Injection**:
   `{ id: "d1", creatorPhone: "11953292570", creditorPhone: "11953292570", debtorPhone: "11988887777", amount: -500, description: "Exploit", status: "confirmed" }` -> REJECTED (amount <= 0)
2. **Ghost Key Injection on User Creation**:
   `{ id: "u1", name: "Attacker", phone: "11999999999", isAdmin: true, bypassSecurity: true }` -> REJECTED (disallowed keys)
3. **Huge String Denial of Wallet in Debt Description**:
   `{ id: "d2", creatorPhone: "11953292570", creditorPhone: "11953292570", debtorPhone: "11988887777", amount: 100, description: "A".repeat(5000), status: "confirmed" }` -> REJECTED (description.size() > 500)
4. **Invalid Path Variable Characters**:
   Document write to `/debts/../../../evil-path` or `/debts/id-with-$$$$-invalid` -> REJECTED (`!isValidId(debtId)`)
5. **Unauthorized APK Update by Non-Admin**:
   Write to `/apkUpdates/latest` with `publishedBy: "11911112222"` instead of admin `11953292570` -> REJECTED
6. **Payment with Zero or Negative Amount**:
   `{ id: "p1", payerPhone: "11999999999", receiverPhone: "11953292570", amount: 0, date: "2026-12-15" }` -> REJECTED (amount <= 0)
7. **Tampering with Terminal Settled Debt**:
   Update an existing debt that has `status == 'settled'` to increase amount or revert status -> REJECTED (terminal state locking)
8. **Malicious Notification Injection with Invalid Type**:
   `{ id: "n1", recipientPhone: "11999999999", senderPhone: "11953292570", type: "system_root_exploit", title: "Fake", message: "Fake", read: false }` -> REJECTED (type not in enum)
9. **Phone Change Request with Empty Approvals Array Bypass**:
   `{ id: "pc1", userId: "u1", oldPhone: "11999999999", newPhone: "", requesterName: "Hacker", status: "completed" }` -> REJECTED
10. **Debt Creation Missing Required Fields**:
    `{ id: "d3", amount: 50 }` -> REJECTED (missing creditorPhone, debtorPhone, description, etc.)
11. **User Profile with Invalid Phone Pattern**:
    `{ id: "u2", name: "Bob", phone: "abc-not-a-number" }` -> REJECTED (phone must match `^[0-9]{10,13}$`)
12. **Unbounded SharedPhones Array Injection**:
    `{ id: "d4", ..., sharedPhones: Array(500).fill("11999999999") }` -> REJECTED (sharedPhones.size() > 20)
