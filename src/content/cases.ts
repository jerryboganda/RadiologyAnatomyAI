import type { Region } from '../lib/body'
export type Case = {
  id: string; title: string; region: Region; scan: string; level: 'Core' | 'Advanced'; minutes: number; pro?: boolean
  history: string; ask: string; plane: 'axial' | 'coronal' | 'sagittal'; preset: string; second?: string
  /** labels that count as the finding; the nearest edge is scored */
  target: number[]; near: number
  /** when the finding is a stretch of a normal label: that label, its slices, and where to look */
  around?: { label: number; z: [number, number]; at: [number, number, number] }
  options: { t: string; ok?: boolean; why: string }[]
  signs: { t: string; ok: boolean }[]
  reveal: { t: string; label?: number }[]; teach: string[]; links: { t: string; href: string }[]
}
/** Histories are written for teaching. The scans are real, anonymised and openly licensed; they do not belong to these stories. */
export const CASES: Case[] = [
  { id: 'glioma', title: 'New headaches and a clumsy hand', region: 'head', scan: 'case-glioma', level: 'Core', minutes: 6, plane: 'axial', preset: 'Standard', second: 'FLAIR',
    history: 'A 58-year-old teacher has had morning headaches for six weeks. Two days ago one hand became clumsy, and last night there was a first seizure. No fever. No cancer in the past.',
    ask: 'Scroll through the brain and tap the abnormality. Slide between T1 with contrast and FLAIR.', target: [2, 3, 1], near: 12,
    signs: [{ t: 'Thick, irregular ring of enhancement', ok: true }, { t: 'Dark, non-enhancing centre', ok: true }, { t: 'Swelling of the white matter around it on FLAIR', ok: true }, { t: 'Smooth broad base against the dura', ok: false }],
    options: [{ t: 'High-grade glioma', ok: true, why: 'One mass with an irregular enhancing rim, a dead centre and swelling that spreads along white matter.' }, { t: 'Meningioma', why: 'A meningioma sits outside the brain on a broad dural base and enhances evenly.' }, { t: 'Acute middle cerebral artery infarct', why: 'An infarct follows an arterial territory and starts within minutes, not weeks.' }, { t: 'Multiple sclerosis plaque', why: 'Plaques are small, usually several, and rarely push the brain aside.' }],
    reveal: [{ t: 'The enhancing rim is living tumour with leaky vessels.', label: 3 }, { t: 'The dark centre is tissue that has outgrown its blood supply.', label: 2 }, { t: 'The bright zone on FLAIR is swelling mixed with scattered tumour cells.', label: 1 }],
    teach: ['Contrast shows where the barrier between blood and brain has failed, not where the tumour ends.', 'An abscess can look the same. Its rim is thinner and its centre is bright on diffusion imaging.', 'Find the motor strip before planning a biopsy: the hand area is the knob on the precentral gyrus.'],
    links: [{ t: 'Precentral gyrus', href: '/library/precentral-gyrus' }, { t: 'Normal brain MRI', href: '/scans/brain-lobes' }] },
  { id: 'lung-nodule', title: 'A cough that will not leave', region: 'thorax', scan: 'case-lung', level: 'Core', minutes: 5, plane: 'axial', preset: 'Lung',
    history: 'A 66-year-old who smoked for forty years has coughed for three months and lost five kilograms. Twice there was a streak of blood.',
    ask: 'Use the lung window. Tap the abnormality.', target: [1], near: 14,
    signs: [{ t: 'Solid soft tissue inside the lung', ok: true }, { t: 'Edges that are not smooth', ok: true }, { t: 'A fluid level inside a cavity', ok: false }, { t: 'Many tiny nodules in both lungs', ok: false }],
    options: [{ t: 'Primary lung cancer', ok: true, why: 'A single solid mass in a long-term smoker with weight loss is cancer until tissue says otherwise.' }, { t: 'Lobar pneumonia', why: 'Pneumonia fills a lobe, shows air-filled bronchi and comes with fever over days.' }, { t: 'Pulmonary embolism', why: 'An embolus is a filling defect inside an artery and needs a contrast study timed for the arteries.' }, { t: 'Miliary tuberculosis', why: 'Miliary disease is thousands of tiny nodules spread evenly through both lungs.' }],
    reveal: [{ t: 'The mass replaces air-filled lung, so it is white on the lung window.', label: 1 }],
    teach: ['Always look twice: once on the lung window and once on soft tissue, for nodes and the chest wall.', 'Size matters. The risk of cancer rises steeply once a solid nodule passes 8 mm.', 'Name the lobe. It decides the operation.'],
    links: [{ t: 'Right lung, upper lobe', href: '/library/superior-lobe-of-right-lung' }, { t: 'Normal chest CT', href: '/scans/thorax' }] },
  { id: 'liver-lesions', title: 'Raised liver enzymes', region: 'abdomen', scan: 'case-liver', level: 'Advanced', minutes: 6, plane: 'axial', preset: 'Liver',
    history: 'A 61-year-old had a bowel tumour removed two years ago. A routine blood test now shows raised liver enzymes. There is no pain and no jaundice.',
    ask: 'Use the liver window and tap a lesion inside the liver.', target: [2], near: 12,
    signs: [{ t: 'Darker than the liver around it', ok: true }, { t: 'Edges less sharp than a cyst', ok: true }, { t: 'As dark as water throughout', ok: false }, { t: 'Gas inside the lesion', ok: false }],
    options: [{ t: 'Liver metastases', ok: true, why: 'Dark, poorly outlined lesions on portal venous CT in someone with bowel cancer.' }, { t: 'Simple cysts', why: 'A cyst measures close to 0 HU and has a wall too thin to see.' }, { t: 'Fatty liver', why: 'Fat darkens the whole liver or large areas, without forming a mass.' }, { t: 'Pyogenic abscess', why: 'An abscess brings fever, and often a ring of enhancement and gas.' }],
    reveal: [{ t: 'The lesion takes up less contrast than normal liver because metastases are fed by the hepatic artery, not the portal vein.', label: 2 }, { t: 'Normal liver is brightest in this phase.', label: 1 }],
    teach: ['Blood from the bowel reaches the liver first, through the portal vein.', 'Report the segment. Surgeons plan by segments, not by lobes.', 'Measure the density: below 20 HU favours fluid.'],
    links: [{ t: 'Liver', href: '/library/liver' }, { t: 'Hepatic portal vein', href: '/library/hepatic-portal-vein' }] },
  { id: 'colon-mass', title: 'Tired, pale and constipated', region: 'pelvis', scan: 'case-colon', level: 'Advanced', minutes: 6, plane: 'axial', preset: 'Soft tissue',
    history: 'A 70-year-old has been tired for months. Bowel habit has changed and the haemoglobin is 84 g/L with small red cells.',
    ask: 'Follow the large bowel and tap where its wall is abnormal.', target: [1], near: 16,
    signs: [{ t: 'Bowel wall much thicker on one side', ok: true }, { t: 'Narrowed lumen at that level', ok: true }, { t: 'Free gas under the diaphragm', ok: false }, { t: 'Swirled mesenteric vessels', ok: false }],
    options: [{ t: 'Colorectal cancer', ok: true, why: 'Short, irregular thickening that narrows the lumen, with iron deficiency from slow bleeding.' }, { t: 'Diverticulitis', why: 'It affects a longer segment with small pouches, pain and fever.' }, { t: 'Sigmoid volvulus', why: 'A twisted loop is hugely dilated and folds on itself.' }, { t: 'Crohn disease', why: 'Usually the last part of the ileum, in a younger person.' }],
    reveal: [{ t: 'The thick segment is the tumour.', label: 1 }],
    teach: ['Iron deficiency in an older adult needs a look at the bowel.', 'CT without bowel preparation misses small tumours. Colonoscopy confirms and samples.', 'Next, check the liver, the nodes along the vessels and the lungs.'],
    links: [{ t: 'Normal pelvis CT', href: '/scans/pelvis' }, { t: 'Liver', href: '/library/liver' }] },
  { id: 'aortic-aneurysm', title: 'A pulsing lump, found by chance', region: 'abdomen', scan: 'aorta', level: 'Core', minutes: 5, plane: 'axial', preset: 'Vessels',
    history: 'A 72-year-old smoker with high blood pressure mentions a pulse in the abdomen when lying in bed. There is no pain.',
    ask: 'Follow the aorta down from the chest and tap where it is widest.', target: [], near: 14, around: { label: 3, z: [77, 157], at: [131, 118, 117] },
    signs: [{ t: 'Aorta wider than 3 cm', ok: true }, { t: 'Dark clot lining the wall', ok: true }, { t: 'A thin flap dividing the lumen', ok: false }, { t: 'Contrast leaking behind the peritoneum', ok: false }],
    options: [{ t: 'Aortic aneurysm with thrombus', ok: true, why: 'The outer wall is far wider than normal and part of the lumen is filled with clot that does not enhance.' }, { t: 'Aortic dissection', why: 'A dissection shows an inner flap with contrast on both sides.' }, { t: 'Ruptured aneurysm', why: 'Rupture brings severe pain and blood around the aorta.' }, { t: 'Normal ageing aorta', why: 'The aorta may widen a little with age but stays under 3 cm in the abdomen.' }],
    reveal: [{ t: 'The bright centre is flowing blood. The grey crescent around it is clot.' }],
    teach: ['Measure from outer wall to outer wall. Clot counts.', 'In this scan the labelled aorta reaches about 64 mm across at its widest, by our own measurement of the label.', 'Repair is usually offered from 55 mm, because the yearly risk of rupture then passes the risk of surgery.'],
    links: [{ t: 'Abdominal aorta', href: '/library/abdominal-aorta' }, { t: 'Blood flow in vessels', href: '/physiology/vessel-flow' }] },
]
