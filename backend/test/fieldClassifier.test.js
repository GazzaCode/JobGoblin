import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyField } from '../src/browser/fieldClassifier.js';

test('classifies common personal, enum, upload, open-ended and sensitive fields', () => {
  assert.deepEqual(classifyField({ name: 'first_name', label: 'First name', type: 'text' }), { category: 'KNOWN_DETERMINISTIC', key: 'firstName' });
  assert.deepEqual(classifyField({ name: 'rights', label: 'Australian working rights', type: 'radio' }), { category: 'KNOWN_ENUM', key: 'workRights' });
  assert.deepEqual(classifyField({ name: 'resume', label: 'Upload CV', type: 'file' }), { category: 'KNOWN_DETERMINISTIC', key: 'resume' });
  assert.deepEqual(classifyField({ name: 'interest', label: 'Why are you interested in this role?', type: 'textarea' }), { category: 'OPEN_ENDED', key: 'roleInterest' });
  assert.equal(classifyField({ name: 'clearance', label: 'Security clearance number', type: 'text', required: true }).category, 'SENSITIVE');
  assert.equal(classifyField({ name: 'mystery', label: 'Unrecognized required answer', type: 'text', required: true }).category, 'UNKNOWN');
});
