import CheevoTemplate from './cheevos/CheevoTemplate.js'
import { cheevosRegistry } from './registry.js'

const normaliseDetectorId = (detectorId) => String(detectorId ?? '')
  .trim()
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')

// Hosts fall back to the cheevos set's title when it has no detector id. An
// apostrophe normally becomes a dash ("Roc'n Rope" -> roc-n-rope), but a
// possessive like "Santa's Christmas Capers" is registered without it
// (santas-christmas-capers), so try that form when the first one isn't found.
const detectorIdCandidates = (detectorId) => [
  normaliseDetectorId(detectorId),
  normaliseDetectorId(String(detectorId ?? '').replace(/['‘’`]/g, ''))
]

export async function createCheevos(detectorId, options = {}) {
  const id = detectorIdCandidates(detectorId).find((candidate) => cheevosRegistry[candidate])
  const loadCheevos = id && cheevosRegistry[id]

  if (!loadCheevos) {
    return new CheevoTemplate(options)
  }

  const { default: CheevosClass } = await loadCheevos()
  return new CheevosClass(options)
}
