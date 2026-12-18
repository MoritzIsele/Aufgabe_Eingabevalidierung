'use strict';

// Ajv: JSON-Schema-Validierung des Datensatzes (Metadaten)
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const datasetSchema = require('./dataset.schema.json');

const ajv = new Ajv({ allErrors: true, strict: true });
addFormats(ajv);

const validateDataset = ajv.compile(datasetSchema);

function formatAjvErrors(errors) {
  return (errors || []).map((e) => ({
    path: e.instancePath || '/',
    message: e.message,
    params: e.params,
  }));
}

module.exports = { validateDataset, formatAjvErrors };
