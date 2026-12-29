import type { V3 } from '../engine/gl'
import { slugify, topics, type Region } from './body'

export type ScanInfo = { id: string; title: string; mod: 'CT' | 'MR'; seq: string; region: Region; about: string; count: number; mb: number; source: string; best: 'a' | 'c' | 's'; preset: string; pro?: boolean }
export const SCANS: ScanInfo[] = [
  { id: 'thorax', title: 'Chest CT with contrast', mod: 'CT', seq: 'Portal venous contrast', region: 'thorax', about: 'Heart chambers, great vessels, lung lobes and the thoracic spine in a young adult with no reported disease.', count: 77, mb: 4.5, source: 'TotalSegmentator s0310', best: 'c', preset: 'Soft tissue' },
  { id: 'abdomen', title: 'Abdomen CT with contrast', mod: 'CT', seq: 'Portal venous contrast', region: 'abdomen', about: 'Solid organs, bowel, the aorta and its branches, from the diaphragm to the bladder.', count: 63, mb: 7.7, source: 'TotalSegmentator s0461', best: 'c', preset: 'Soft tissue' },
  { id: 'pelvis', title: 'Pelvis and hips CT', mod: 'CT', seq: 'No reported disease', region: 'pelvis', about: 'Hip bones, gluteal muscles, bladder and iliac vessels. Metal near the hips causes streaks, as it does in practice.', count: 23, mb: 8.1, source: 'TotalSegmentator s1371', best: 'c', preset: 'Bone' },
  { id: 'head-neck', title: 'Head and neck CT', mod: 'CT', seq: 'Soft tissue', region: 'neck', about: 'Skull, brain, thyroid and the upper cervical spine in an older adult.', count: 14, mb: 4.6, source: 'TotalSegmentator s1369', best: 's', preset: 'Soft tissue' },
  { id: 'brain-lobes', title: 'Brain MRI: cortex and lobes', mod: 'MR', seq: 'T1 and T2', region: 'head', about: 'An averaged adult brain with every gyrus of the cortex labelled. Slide between T1 and T2.', count: 109, mb: 9.5, source: 'MNI152 2009c template', best: 'c', preset: 'Standard' },
  { id: 'brain-deep', title: 'Brain MRI: deep nuclei', mod: 'MR', seq: 'T1 and T2', region: 'head', about: 'Thalamic nuclei, basal ganglia, hippocampal subfields and brainstem, down to one millimetre.', count: 128, mb: 9.4, source: 'MNI152 2009c template', best: 'c', preset: 'Standard', pro: true },
  { id: 'spine', title: 'Lumbar spine MRI', mod: 'MR', seq: 'T2, thin slices', region: 'back', about: 'Vertebrae, discs and the spinal canal. Compare the water signal from disc to disc.', count: 15, mb: 7.2, source: 'SPIDER 5', best: 's', preset: 'Standard' },
  { id: 'abdomen-mr', title: 'Upper abdomen MRI', mod: 'MR', seq: 'T1 after contrast', region: 'abdomen', about: 'The same organs as the CT, in a different language: fat is dark here and vessels are bright.', count: 25, mb: 8.9, source: 'TotalSegmentator MRI s1236', best: 'a', preset: 'Standard', pro: true },
  { id: 'aorta', title: 'CT angiogram of the trunk', mod: 'CT', seq: 'Arterial contrast', region: 'thorax', about: 'Arterial contrast from the neck to the thighs, with 103 labelled structures and one important finding.', count: 103, mb: 16.5, source: 'TotalSegmentator s1387', best: 'c', preset: 'Vessels', pro: true },
]
export const scanInfo = (id: string) => SCANS.find((s) => s.id === id)
export const thumb = (id: string, v = scanInfo(id)?.best ?? 'a') => `/data/scans/${id}/${v}.webp`

/** Looking through a thick slab: at its brightest points, its darkest, or the mean. No thickness means one slice. */
export type Slab = { mm: number; by: 'max' | 'min' | 'mean' }
export const SLABS: { label: string; slab: Slab }[] = [{ label: 'One slice', slab: { mm: 0, by: 'max' } }, ...([['MIP', 'max', [10, 20, 40]], ['MinIP', 'min', [10, 20]], ['Mean', 'mean', [5, 10]]] as const).flatMap(([n, by, l]) => l.map((mm) => ({ label: `${n}, ${mm} mm`, slab: { mm, by } })))]
export const PRESETS: Record<'CT' | 'MR', { label: string; c: number; w: number }[]> = {
  CT: [{ label: 'Soft tissue', c: 40, w: 400 }, { label: 'Lung', c: -550, w: 1500 }, { label: 'Bone', c: 480, w: 2000 }, { label: 'Brain', c: 38, w: 90 }, { label: 'Liver', c: 85, w: 170 }, { label: 'Vessels', c: 180, w: 620 }],
  MR: [{ label: 'Standard', c: 118, w: 236 }, { label: 'High contrast', c: 120, w: 150 }, { label: 'Fluid', c: 185, w: 140 }, { label: 'Dark detail', c: 60, w: 120 }],
}

const CTX: Record<string, [string, string]> = {
  bankssts: ['Banks of superior temporal sulcus', 'superior-temporal-sulcus'], caudalanteriorcingulate: ['Caudal anterior cingulate cortex', 'cingulate-gyrus-and-sulcus-middle-anterior-part'], caudalmiddlefrontal: ['Middle frontal gyrus, back', 'middle-frontal-gyrus'], cuneus: ['Cuneus', 'cuneus'], entorhinal: ['Entorhinal cortex', ''], fusiform: ['Fusiform gyrus', 'lateral-occipitotemporal-gyrus'],
  inferiorparietal: ['Inferior parietal lobule', 'angular-gyrus'], inferiortemporal: ['Inferior temporal gyrus', 'inferior-temporal-gyrus'], isthmuscingulate: ['Isthmus of cingulate gyrus', ''], lateraloccipital: ['Lateral occipital cortex', 'lateral-occipital-gyrus-middle-occipital-gyrus'], lateralorbitofrontal: ['Lateral orbitofrontal cortex', 'orbital-gyri'], lingual: ['Lingual gyrus', 'lingual-gyrus'], medialorbitofrontal: ['Medial orbitofrontal cortex', 'straight-gyrus-gyrus-rectus'],
  middletemporal: ['Middle temporal gyrus', 'middle-temporal-gyrus'], parahippocampal: ['Parahippocampal gyrus', 'medial-occipitotemporal-gyrus-parahippocampal'], paracentral: ['Paracentral lobule', 'paracentral-gyrus-and-sulcus'], parsopercularis: ['Inferior frontal gyrus, opercular part', 'opercular-part-of-inferior-frontal-gyrus'], parsorbitalis: ['Inferior frontal gyrus, orbital part', 'orbital-part-of-inferior-frontal-gyrus'], parstriangularis: ['Inferior frontal gyrus, triangular part', 'triangular-part-of-inferior-frontal-gyrus'],
  pericalcarine: ['Primary visual cortex', 'calcarine-sulcus'], postcentral: ['Postcentral gyrus', 'postcentral-gyrus'], posteriorcingulate: ['Posterior cingulate cortex', 'cingulate-gyrus-and-sulcus-posterior-dorsal-part'], precentral: ['Precentral gyrus', 'precentral-gyrus'], precuneus: ['Precuneus', 'precuneus'], rostralanteriorcingulate: ['Rostral anterior cingulate cortex', ''], rostralmiddlefrontal: ['Middle frontal gyrus, front', 'middle-frontal-gyrus'], superiorfrontal: ['Superior frontal gyrus', 'superior-frontal-gyrus'],
  superiorparietal: ['Superior parietal lobule', 'superior-parietal-lobule'], superiortemporal: ['Superior temporal gyrus', 'superior-temporal-gyrus-lateral-part'], supramarginal: ['Supramarginal gyrus', 'supramarginal-gyrus'], frontalpole: ['Frontal pole', 'transverse-frontopolar-gyrus-and-sulcus'], temporalpole: ['Temporal pole', 'temporal-pole'], transversetemporal: ['Transverse temporal gyrus', 'transverse-temporal-gyri'], insula: ['Insula', 'circular-sulcus-of-insula'],
}
/** Segmentation file names to readable names, with the matching 3D structure when the atlas has one. */
const MAP: Record<string, [string, string?]> = {
  adrenal_gland: ['Suprarenal gland', 'suprarenal-gland'], aorta: ['Aorta', 'abdominal-aorta'], autochthon: ['Deep back muscles', 'longissimus-thoracis-muscle'], colon: ['Colon', 'transverse-colon'], duodenum: ['Duodenum', 'duodenum'], esophagus: ['Oesophagus', 'oesophagus'], heart: ['Heart', 'left-ventricle'], iliopsoas: ['Iliopsoas', 'psoas-major'], inferior_vena_cava: ['Inferior vena cava', 'inferior-vena-cava-abdominal-part'], intervertebral_discs: ['Intervertebral discs', 'intervertebral-disc-l3-l4'], kidney: ['Kidney', 'kidney'], liver: ['Liver', 'liver'], lung: ['Lung', 'superior-lobe-of-right-lung'],
  pancreas: ['Pancreas', 'pancreas'], portal_vein_and_splenic_vein: ['Portal and splenic veins', 'hepatic-portal-vein'], small_bowel: ['Small bowel', 'jejunum'], spinal_cord: ['Spinal cord', 'spinal-dura'], spleen: ['Spleen', 'spleen'], stomach: ['Stomach', 'stomach'], vertebrae: ['Vertebral column', 'vertebra-l3'], costal_cartilages: ['Costal cartilages', 'costal-cartilage-of-fifth-rib'], femur: ['Femur', 'femur'], gallbladder: ['Gallbladder', 'gallbladder'], gluteus_maximus: ['Gluteus maximus', 'gluteus-maximus-muscle'], gluteus_medius: ['Gluteus medius', 'gluteus-medius-muscle'], gluteus_minimus: ['Gluteus minimus', 'gluteus-minimus-muscle'],
  hip: ['Hip bone', 'hip-bone'], iliac_artery: ['Iliac artery', 'common-iliac-artery'], iliac_vena: ['Iliac vein', 'common-iliac-vein'], lung_lower_lobe: ['Lower lobe of lung', 'inferior-lobe-of-%s-lung'], lung_upper_lobe: ['Upper lobe of lung', 'superior-lobe-of-%s-lung'], lung_middle_lobe: ['Middle lobe of lung', 'middle-lobe-of-right-lung'], prostate: ['Prostate', 'prostate'], sacrum: ['Sacrum', 'sacrum'], urinary_bladder: ['Urinary bladder', 'urinary-bladder'], atrial_appendage: ['Atrial appendage', 'left-atrium'], brachiocephalic_trunk: ['Brachiocephalic trunk', 'brachiocephalic-trunk'], brachiocephalic_vein: ['Brachiocephalic vein', 'left-brachiocephalic-vein'],
  clavicula: ['Clavicle', 'clavicle'], common_carotid_artery: ['Common carotid artery', '%s-common-carotid-artery'], pulmonary_vein: ['Pulmonary veins', 'left-superior-pulmonary-vein'], scapula: ['Scapula', 'scapula'], sternum: ['Sternum', 'body-of-sternum'], subclavian_artery: ['Subclavian artery', '%s-subclavian-artery'], superior_vena_cava: ['Superior vena cava', 'superior-vena-cava'], thyroid_gland: ['Thyroid gland', 'thyroid-gland'], trachea: ['Trachea', 'trachea'], brain: ['Brain', 'superior-frontal-gyrus'], humerus: ['Humerus', 'humerus'], skull: ['Skull', 'frontal-bone'], vertebrae_S1: ['Sacral segment S1', 'sacrum'],
}
const DEEP: Record<string, [string, string?]> = {
  CM: ['Centromedian nucleus', 'thalamus'], LGN: ['Lateral geniculate nucleus', 'lateral-geniculate-body'], LP: ['Lateral posterior nucleus', 'thalamus'], MDm: ['Mediodorsal nucleus', 'thalamus'], Pf: ['Parafascicular nucleus', 'thalamus'], PuI: ['Inferior pulvinar', 'thalamus'], PuM: ['Medial pulvinar', 'thalamus'], VA: ['Ventral anterior nucleus', 'thalamus'], VLa: ['Ventral lateral nucleus, front', 'thalamus'], VLp: ['Ventral lateral nucleus, back', 'thalamus'], VPL: ['Ventral posterolateral nucleus', 'thalamus'],
  Thalamus: ['Thalamus', 'thalamus'], Caudate: ['Caudate nucleus', 'caudate-nucleus'], Putamen: ['Putamen', 'putamen'], Pallidum: ['Globus pallidus', 'globus-pallidus'], Hippocampus: ['Hippocampus', 'hippocampus'], Amygdala: ['Amygdala', 'amygdaloid-body'], 'Brain-Stem': ['Brainstem', 'pons'], VentralDC: ['Ventral diencephalon', 'hypothalamus'], 'Lateral-Ventricle': ['Lateral ventricle', 'lateral-ventricle'], 'Inf-Lat-Vent': ['Temporal horn of lateral ventricle', 'lateral-ventricle'], '3rd-Ventricle': ['Third ventricle', 'third-ventricle'], '4th-Ventricle': ['Fourth ventricle', 'fourth-ventricle'], CSF: ['Cerebrospinal fluid'], 'Cerebral-White-Matter': ['Cerebral white matter', 'white-matter-of-telencephalon'], 'Cerebellum-White-Matter': ['Cerebellar white matter'], 'Cerebellum-Cortex': ['Cerebellar cortex', 'tonsil-of-cerebellum'], 'Accumbens-area': ['Nucleus accumbens'], 'choroid-plexus': ['Choroid plexus', 'choroid-plexus'], 'Optic-Chiasm': ['Optic chiasm', 'optic-chiasm'], 'WM-hypointensities': ['White matter spots'], vessel: ['Perivascular space'],
  CC_Posterior: ['Splenium of corpus callosum', 'corpus-callosum'], CC_Mid_Posterior: ['Corpus callosum, back of body', 'corpus-callosum'], CC_Central: ['Corpus callosum, middle of body', 'corpus-callosum'], CC_Mid_Anterior: ['Corpus callosum, front of body', 'corpus-callosum'], CC_Anterior: ['Genu of corpus callosum', 'corpus-callosum'], 'subthalamic-nuclei': ['Subthalamic nucleus'], 'globus-pallidus-interna': ['Globus pallidus, internal segment', 'globus-pallidus'], 'globus-pallidus-externa': ['Globus pallidus, external segment', 'globus-pallidus'], 'periaqueductal-grey': ['Periaqueductal grey', 'aqueduct-of-midbrain'], 'lateral-geniculate-nucleus': ['Lateral geniculate nucleus', 'lateral-geniculate-body'], 'medial-geniculate-nucleus': ['Medial geniculate nucleus', 'medial-geniculate-body'], CA1: ['Hippocampal field CA1', 'hippocampus'], CA23: ['Hippocampal fields CA2 and CA3', 'hippocampus'],
  SCP: ['Superior cerebellar peduncle', 'superior-cerebellar-peduncle'], Medulla: ['Medulla oblongata', 'medulla-oblongata'], HATA: ['Hippocampus-amygdala transition'], HP_tail: ['Tail of hippocampus', 'hippocampus'], hippocampal_fissure: ['Hippocampal fissure', 'hippocampus'], 'Corticoamygdaloid-transitio': ['Corticoamygdaloid transition', 'amygdaloid-body'], 'Anterior-amygdaloid-area-AAA': ['Anterior amygdaloid area', 'amygdaloid-body'],
}
const FIELD: [RegExp, string][] = [[/^GC-ML-DG/, 'Dentate gyrus'], [/^molecular_layer_HP/, 'Molecular layer of hippocampus'], [/^presubiculum/, 'Presubiculum'], [/^subiculum/, 'Subiculum'], [/^CA1/, 'Hippocampal field CA1'], [/^CA3/, 'Hippocampal field CA3'], [/^CA4/, 'Hippocampal field CA4']]
const AMYG = /^(Lateral|Basal|Central|Medial|Cortical|Accessory-Basal|Paralaminar)-nucleus$/
const LOWER = new Map(Object.keys(DEEP).map((k) => [k.toLowerCase(), k]))
/** Background tissue that would otherwise flood the colour overlay. */
export const isBackdrop = (raw: string) => /White-Matter|WM-hypo|^CSF$|vessel$/i.test(raw)
export type Named = { name: string; side: '' | 'l' | 'r'; slug?: string }
const memo = new Map<string, Named>()
export function nameLabel(raw: string): Named {
  const c = memo.get(raw)
  if (c) return c
  let side: Named['side'] = '', name = raw, slug: string | undefined
  const cx = /^ctx-(l|r)h-(.+)$/.exec(raw)
  if (cx) { side = cx[1] as 'l' | 'r'; const m = CTX[cx[2]!]; name = m?.[0] ?? cx[2]!; slug = m?.[1] || undefined }
  else {
    let k = raw
    const m = /^(left|right)[-_](.+)$/i.exec(k), t = /^(.+?)_(left|right)(?:_(\d+))?$/.exec(k)
    if (m) { side = m[1]!.toLowerCase() === 'left' ? 'l' : 'r'; k = m[2]! } else if (t) { side = t[2] === 'left' ? 'l' : 'r'; k = t[3] ? `${t[1]}_${t[3]}` : t[1]! }
    const rib = /^rib_(\d+)$/.exec(k), v = /^[Vv]ertebrae?[_ ]([CTL]\d+)$/.exec(k)
    const ORD = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth', 'Eleventh', 'Twelfth']
    if (rib) { name = `${ORD[+rib[1]! - 1]} rib`; slug = slugify(name) }
    else if (v) { name = v[1] === 'C1' ? 'Atlas (C1)' : v[1] === 'C2' ? 'Axis (C2)' : `Vertebra ${v[1]}`; slug = slugify(name) }
    else if (FIELD.some((f) => f[0].test(k))) { name = `${FIELD.find((f) => f[0].test(k))![1]}${/head$/.test(k) ? ', head' : /body$/.test(k) ? ', body' : ''}`; slug = 'hippocampus' }
    else if (AMYG.test(k)) { name = `${k.replace(/-/g, ' ')} of amygdala`; slug = 'amygdaloid-body' }
    else { const h = MAP[k] ?? DEEP[k] ?? DEEP[LOWER.get(k.toLowerCase()) ?? '']; if (h) { name = h[0]; slug = h[1]?.replace('%s', side === 'l' ? 'left' : 'right') } else { name = k.replace(/[-_]+/g, ' ').replace(/^\w/, (x) => x.toUpperCase()); slug = slugify(name) } }
  }
  if (slug && topics.size && !topics.has(slug)) slug = undefined
  const o: Named = { name, side, slug }
  if (topics.size) memo.set(raw, o)
  return o
}
export const labelTitle = (raw: string) => { const n = nameLabel(raw); return n.side ? `${n.name}, ${n.side === 'l' ? 'left' : 'right'}` : n.name }

const COL: [RegExp, V3][] = [
  [/tumour|enhancing/i, [0.95, 0.42, 0.3]], [/oedema/i, [0.45, 0.7, 0.95]], [/aorta|artery|trunk/i, [0.9, 0.27, 0.24]], [/vein|vena/i, [0.33, 0.5, 0.88]], [/heart|atrial/i, [0.83, 0.33, 0.32]], [/lung/i, [0.93, 0.66, 0.68]], [/liver/i, [0.68, 0.36, 0.26]], [/spleen/i, [0.63, 0.31, 0.45]], [/kidney/i, [0.78, 0.42, 0.32]], [/adrenal/i, [0.93, 0.77, 0.36]], [/pancreas/i, [0.93, 0.76, 0.5]], [/stomach/i, [0.88, 0.59, 0.52]], [/duodenum|small_bowel/i, [0.92, 0.68, 0.58]], [/colon/i, [0.78, 0.56, 0.42]], [/gallbladder/i, [0.5, 0.72, 0.36]], [/bladder/i, [0.92, 0.82, 0.5]], [/prostate/i, [0.78, 0.55, 0.68]], [/esophagus/i, [0.83, 0.6, 0.46]], [/trachea/i, [0.6, 0.82, 0.87]], [/thyroid/i, [0.84, 0.46, 0.38]], [/cord|canal/i, [0.95, 0.85, 0.5]], [/disc/i, [0.5, 0.78, 0.82]], [/glute|psoas|autoch/i, [0.75, 0.33, 0.29]], [/^brain$/i, [0.9, 0.77, 0.72]], [/cartilage/i, [0.7, 0.83, 0.87]], [/ventricle|csf|vent$/i, [0.42, 0.66, 0.88]],
]
export function labelColour(raw: string): V3 {
  for (const [r, c] of COL) if (r.test(raw)) return c
  if (/rib|vertebra|hip|femur|sacrum|scapula|clavic|sternum|humerus|skull/i.test(raw)) { const h = hash(raw) * 0.16 - 0.08; return [0.88 + h, 0.82 + h, 0.68 + h] }
  // brain regions: hue from the name without its side, so left and right match
  const h = hash(nameLabel(raw).name) * 6.283, L = 0.66 + 0.12 * Math.sin(h * 3)
  return [L + 0.2 * Math.cos(h), L + 0.17 * Math.cos(h - 2.09), L + 0.2 * Math.cos(h + 2.09)]
}
const hash = (s: string) => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296 }

/** Where a 3D structure can be found on scans; filled once per session from the scan lists. */
let index: Promise<Map<string, { scan: string; label: number; raw: string; ml: number; whole?: string }[]>> | undefined
const CHEST = ['thorax', 'aorta'], BELLY = ['abdomen', 'aorta']
/** One outline can hold several atlas structures: label -> what it is called, the other parts inside it, and the scans that reach them. */
export const WHOLE: Record<string, [string, string[], string[]][]> = {
  aorta: [['aorta', ['ascending-aorta', 'aortic-arch', 'thoracic-aorta'], CHEST]], heart: [['heart', ['right-ventricle', 'left-atrium', 'right-atrium'], CHEST]], sternum: [['sternum', ['manubrium-of-sternum', 'xiphoid-process'], CHEST]],
  colon: [['colon', ['ascending-colon', 'descending-colon', 'sigmoid-colon'], BELLY], ['colon', ['sigmoid-colon'], ['pelvis']]], iliopsoas: [['iliopsoas', ['iliacus-muscle'], [...BELLY, 'pelvis']]], portal_vein_and_splenic_vein: [['portal and splenic veins', ['splenic-vein'], [...BELLY, 'abdomen-mr']]],
  skull: [['skull', ['parietal-bone', 'temporal-bone', 'occipital-bone', 'sphenoid-bone'], ['head-neck']]], autochthon: [['deep back muscles', ['iliocostalis-lumborum-muscle', 'multifidus-lumborum-muscle'], BELLY], ['deep back muscles', ['iliocostalis-thoracis-muscle', 'spinalis-thoracis-muscle', 'semispinalis-thoracis-muscle'], CHEST]],
}
/** Where a scan label leads in the atlas. A chest scan shows the thoracic aorta, not the abdominal one. */
export const inAtlas = (raw: string, scan: string) => (raw === 'aorta' && scan === 'thorax' ? 'thoracic-aorta' : nameLabel(raw).slug)
export const scanIndex = () => (index ??= Promise.all(SCANS.map((s) => fetch(`/data/scans/${s.id}/scan.json`).then((r) => r.json() as Promise<{ labels: { l: number; n: string; ml: number }[] }>).then((j) => [s.id, j.labels] as const))).then((all) => {
  type Hit = { scan: string; label: number; raw: string; ml: number; whole?: string }
  const m = new Map<string, Hit[]>(), put = (slug: string, h: Hit) => m.set(slug, [...(m.get(slug) ?? []), h])
  for (const [scan, ls] of all) for (const l of ls) {
    const n = nameLabel(l.n), h = { scan, label: l.l, raw: l.n, ml: l.ml }
    if (n.slug) put(n.slug, h)
    for (const [whole, parts, scans] of WHOLE[l.n.replace(/_(left|right)$/, '')] ?? []) if (scans.includes(scan)) for (const p of parts) put(p, { ...h, whole })
  }
  return m
}).catch((e) => { index = undefined; throw e }))
