-- Migration 0025: Bank Receipt / Deposit Slip Attachment on Fee Payments
-- Stores validated image (JPEG/PNG/WebP) or PDF data URLs + original filename
-- for bank deposit slips, IBFT screenshots, and wallet transfer receipts.

ALTER TABLE fee_payments
  ADD COLUMN IF NOT EXISTS bank_receipt_url text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS bank_receipt_name text NOT NULL DEFAULT '';
