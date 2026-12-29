import { For, Show } from 'solid-js'
import { setContext, setTitle } from '../lib/ui'
import { PublicHead } from '../ui/public'

type Src = { name: string; by: string; use: string; lic: string; href: string; check?: string }
const GROUPS: { title: string; items: Src[] }[] = [
  { title: 'The body in 3D', items: [
    { name: 'Z-Anatomy', by: 'Gauthier Kervyn and contributors, built on BodyParts3D by the Database Center for Life Science, Japan', use: 'Shapes and Latin names of 3,871 structures. We reduced the detail, joined left and right halves, sorted by depth and recoloured.', lic: 'CC BY-SA 4.0', href: 'https://www.z-anatomy.com', check: 'Terms for commercial use sit in a separate document' },
    { name: 'Open 3D Model', by: 'AnatomyTOOL and partner universities', use: 'Muscle attachment areas on the limbs, skull and spine.', lic: 'CC BY-SA 4.0', href: 'https://anatomytool.org/open3dmodel' }] },
  { title: 'Scans', items: [
    { name: 'TotalSegmentator CT', by: 'University Hospital Basel', use: 'Chest, abdomen, pelvis, head and neck, and CT angiogram, with their labels. The abdomen is also a reading case. Single slices, made larger, in the anatomy questions.', lic: 'CC BY 4.0', href: 'https://zenodo.org/records/10047263' },
    { name: 'TotalSegmentator MRI', by: 'University Hospital Basel', use: 'Upper abdomen MRI and its labels.', lic: 'CC BY 4.0', href: 'https://zenodo.org/records/22688334' },
    { name: 'SPIDER', by: 'Radboud University Medical Center', use: 'Lumbar spine MRI with vertebrae, discs and canal. A second patient, made smaller, is a reading case. One slice in the anatomy questions.', lic: 'CC BY 4.0', href: 'https://spider.grand-challenge.org' },
    { name: 'Medical Segmentation Decathlon', by: 'Antonelli and colleagues, 2022', use: 'The tumour studies in the cases.', lic: 'CC BY-SA 4.0', href: 'http://medicaldecathlon.com' },
    { name: 'MNI152 2009c brain template', by: 'McConnell Brain Imaging Centre, McGill University, through TemplateFlow', use: 'Brain MRI in T1 and T2, with the labels of the cortex, thalamus, brainstem and hippocampus that come with it. Slices in the anatomy questions. Copyright (C) 1993-2004 Louis Collins, McConnell Brain Imaging Centre, Montreal Neurological Institute, McGill University.', lic: 'Free use with notice', href: 'https://www.templateflow.org' },
    { name: 'MASSP 2.0 atlas', by: 'Bazin PL, Alkemade A, Miletic S, Forstmann BU, University of Amsterdam, through TemplateFlow', use: 'Labels of the deep nuclei, ventricles and small brainstem parts in the brain MRI.', lic: 'CC BY 4.0', href: 'https://doi.org/10.21942/uva.27291963.v2' }] },
  { title: 'Pictures in the cases', items: [
    { name: 'NIH ChestX-ray14', by: 'We thank the NIH Clinical Center, which provides these films. Wang X, Peng Y, Lu L, Lu Z, Bagheri M, Summers RM. ChestX-ray8: hospital-scale chest X-ray database and benchmarks. CVPR 2017', use: 'Chest films, normal and not. We gave them back their true shape and drew the outlines.', lic: 'No restrictions on use', href: 'https://nihcc.app.box.com/v/ChestXray-NIHCC' },
    { name: 'FracAtlas', by: 'Abedeen I and colleagues, Scientific Data 2023', use: 'Bone films with and without fractures. The outlines and markers are ours.', lic: 'CC BY 4.0', href: 'https://doi.org/10.6084/m9.figshare.22363012' },
    { name: 'BrEaST-Lesions_USG', by: 'Pawłowska A and colleagues, Scientific Data 2024, through The Cancer Imaging Archive', use: 'Breast ultrasound with the results of biopsies and the outlines drawn by radiologists.', lic: 'CC BY 4.0', href: 'https://doi.org/10.7937/9WKK-Q141' },
    { name: 'CBIS-DDSM', by: 'Sawyer-Lee R, Gimenez F, Hoogi A, Rubin D, 2016, through The Cancer Imaging Archive', use: 'Mammograms on film with the result of the biopsy. We cut, turned and shrank them and covered the letters. The outlines are ours.', lic: 'CC BY 3.0', href: 'https://doi.org/10.7937/K9/TCIA.2016.7O02S9CY' },
    { name: 'ISLES 2022', by: 'Hernandez Petzsche MR, de la Rosa E, Hanning U and colleagues, Scientific Data 2022', use: 'MRI of people with a stroke, with outlines drawn by radiologists. The slices were made smaller and matched to each other.', lic: 'CC BY 4.0', href: 'https://doi.org/10.5281/zenodo.7960856' },
    { name: 'Wikimedia Commons', by: 'Hellerhoff, James Heilman MD, the US National Cancer Institute and others. Each case names its author, its licence and its page', use: 'Films, CT, ultrasound and nuclear medicine, normal and not, made smaller.', lic: 'CC BY-SA 4.0 and 3.0, or public domain', href: 'https://commons.wikimedia.org' }] },
  { title: 'Dissection photographs', items: [
    { name: 'Bassett Collection of Stereoscopic Images', by: 'David L. Bassett and William B. Gruber, Stanford University', use: '24 plates with both eyes, cropped and resized. Landmarks on 13 of them were placed by us.', lic: 'CC BY-SA 4.0', href: 'https://lane.stanford.edu', check: 'One Stanford page says non-commercial. Ask for written confirmation' }] },
  { title: 'Type, icons and code', items: [
    { name: 'Hanken Grotesk, Geologica and Newsreader', by: 'Their designers, through Fontsource', use: 'All text.', lic: 'SIL Open Font License', href: 'https://fontsource.org' },
    { name: 'Lucide', by: 'Lucide contributors', use: 'Icons.', lic: 'ISC', href: 'https://lucide.dev' },
    { name: 'SolidJS and meshoptimizer', by: 'Ryan Carniato and Arseny Kapoulkine, with contributors', use: 'The interface, and packing the 3D shapes small enough for a phone.', lic: 'MIT', href: 'https://www.solidjs.com' }] },
]
export default function Credits() {
  setTitle('Sources and licences'); setContext({ kind: 'page', title: 'Sources and licences' })
  return <main class="page"><div class="wrap narrow cred"><PublicHead />
    <header class="head"><h1>Sources and licences</h1><p>Strata stands on open work. This is everything we use, who made it and what we changed.</p></header>
    <For each={GROUPS}>{(g) => <section><h2 class="shelf">{g.title}</h2><ul class="cred-l"><For each={g.items}>{(s) => <li><div class="col gap1"><a class="link" href={s.href} target="_blank" rel="noreferrer">{s.name}</a><span class="small muted">{s.by}</span></div><div class="col gap1"><p>{s.use}</p><span class="small muted">{s.lic}</span><Show when={__PREVIEW__ && s.check}><span class="small warn-t">Before launch: {s.check!.charAt(0).toLowerCase() + s.check!.slice(1)}.</span></Show></div></li>}</For></ul></section>}</For>
    <section><h2 class="shelf">Share alike</h2><p>Where a licence asks for it, our changed versions are under the same licence, and you can ask us for the files.</p></section>
    <section><h2 class="shelf">For learning, not for diagnosis</h2><p>Descriptions, landmarks, cases and tutor answers are teaching material. {__PREVIEW__ ? '' : 'They were drafted by AI, and most have not been checked by an anatomist or doctor yet. '}They are not a medical device and must not guide the care of a patient. The body shown is one adult male; people vary, and a female model is not included yet.</p></section>
  </div></main>
}
