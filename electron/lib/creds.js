'use strict'
/**
 * Secure credential storage for live server connections.
 *
 * Passwords and private keys are never written to JSON in plain text and are
 * never returned to the renderer. On Windows Electron's safeStorage encrypts
 * them with DPAPI (the same store Windows Credential Manager uses for the
 * logged-in user); outside Electron (plain node tests) an AES-256-GCM key
 * derived from the machine and the app folder is used instead.
 *
 * Blob shape: { v: 1, alg: 'dpapi' | 'aes-256-gcm', data: base64 }
 */
const crypto = require('crypto')
const os = require('os')
const fs = require('fs')
const path = require('path')

function safeStorage () {
  try {
    const electron = require('electron')
    if (electron && electron.safeStorage && electron.safeStorage.isEncryptionAvailable()) return electron.safeStorage
  } catch { /* not in electron */ }
  return null
}

function fallbackKey () {
  const { paths } = require('./paths')
  const seed = `localserver7-creds|${os.hostname()}|${os.userInfo().username}|${paths.root}`
  return crypto.createHash('sha256').update(seed).digest()
}

function encrypt (plain) {
  const text = String(plain == null ? '' : plain)
  if (!text) return null
  const ss = safeStorage()
  if (ss) {
    try {
      return { v: 1, alg: 'dpapi', data: ss.encryptString(text).toString('base64') }
    } catch { /* fall through to AES */ }
  }
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', fallbackKey(), iv)
  const enc = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return { v: 1, alg: 'aes-256-gcm', data: Buffer.concat([iv, tag, enc]).toString('base64') }
}

function decrypt (blob) {
  if (!blob || typeof blob !== 'object' || !blob.data) return ''
  try {
    const buf = Buffer.from(blob.data, 'base64')
    if (blob.alg === 'dpapi') {
      const ss = safeStorage()
      if (!ss) return ''
      return ss.decryptString(buf)
    }
    if (blob.alg === 'aes-256-gcm') {
      const iv = buf.subarray(0, 12)
      const tag = buf.subarray(12, 28)
      const enc = buf.subarray(28)
      const decipher = crypto.createDecipheriv('aes-256-gcm', fallbackKey(), iv)
      decipher.setAuthTag(tag)
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8')
    }
  } catch { /* wrong machine / corrupted blob */ }
  return ''
}

function secured () { return !!safeStorage() }

module.exports = { encrypt, decrypt, secured }
