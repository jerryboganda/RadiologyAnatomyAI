export type Area = 'Nerve and muscle' | 'Heart and vessels' | 'Breathing' | 'Kidney and acids' | 'Senses' | 'Hormones'
export type Lesson = { id: string; title: string; area: Area; about: string; minutes: number; pro?: boolean }
export const AREAS: Area[] = ['Nerve and muscle', 'Heart and vessels', 'Breathing', 'Kidney and acids', 'Senses', 'Hormones']
export const LESSONS: Lesson[] = [
  { id: 'action-potential', title: 'Fire a nerve', area: 'Nerve and muscle', about: 'Push a nerve past threshold, then block its channels one by one.', minutes: 8 },
  { id: 'resting-potential', title: 'Why a resting cell is negative', area: 'Nerve and muscle', about: 'Change potassium outside the cell and watch the voltage follow.', minutes: 6 },
  { id: 'synapse', title: 'How a neuron adds up its inputs', area: 'Nerve and muscle', about: 'Time and number of inputs decide whether it fires.', minutes: 6 },
  { id: 'length-tension', title: 'Stretch a sarcomere', area: 'Nerve and muscle', about: 'Slide the filaments and see where force peaks.', minutes: 5 },
  { id: 'twitch', title: 'From twitch to tetanus', area: 'Nerve and muscle', about: 'Raise the firing rate until single twitches fuse.', minutes: 5 },
  { id: 'cardiac-cycle', title: 'One heartbeat, pressure by pressure', area: 'Heart and vessels', about: 'Left ventricle, atrium and aorta on one clock.', minutes: 9 },
  { id: 'pv-loop', title: 'Pressure and volume in one heartbeat', area: 'Heart and vessels', about: 'Change filling, resistance or strength and read the loop.', minutes: 9 },
  { id: 'ecg', title: 'Build an ECG', area: 'Heart and vessels', about: 'Turn the electrical axis and see all six limb leads change.', minutes: 10 },
  { id: 'baroreflex', title: 'What happens when you lose blood', area: 'Heart and vessels', about: 'Watch the reflex defend the pressure, then switch it off.', minutes: 7 },
  { id: 'vessel-flow', title: 'Why radius rules blood flow', area: 'Heart and vessels', about: 'Halve the radius at fixed pressure drop, length and viscosity. Flow falls to one sixteenth in this model.', minutes: 4 },
  { id: 'spirometry', title: 'Read a spirometry curve', area: 'Breathing', about: 'Blow out hard with healthy, narrow or stiff lungs.', minutes: 7 },
  { id: 'lung-mechanics', title: 'Stiff lungs and narrow airways', area: 'Breathing', about: 'Set a ventilator and find out where air gets trapped.', minutes: 8, pro: true },
  { id: 'oxygen-curve', title: 'How blood lets go of oxygen', area: 'Breathing', about: 'Shift the curve with heat, acid and 2,3-DPG.', minutes: 6 },
  { id: 'shunt', title: 'Why extra oxygen may help less than expected', area: 'Breathing', about: 'Let blood bypass ventilated alveoli, then raise the inspired oxygen.', minutes: 6, pro: true },
  { id: 'gfr', title: 'Set the filter', area: 'Kidney and acids', about: 'Squeeze the vessel before or after the glomerulus.', minutes: 7 },
  { id: 'countercurrent', title: 'How the kidney makes strong urine', area: 'Kidney and acids', about: 'Run the loop of Henle one step at a time.', minutes: 7, pro: true },
  { id: 'acid-base', title: 'Name the acid-base problem', area: 'Kidney and acids', about: 'Move carbon dioxide and bicarbonate, and read the diagnosis.', minutes: 8 },
  { id: 'cochlea', title: 'Where a sound lands in the ear', area: 'Senses', about: 'Sweep the pitch and follow the wave along the membrane.', minutes: 5 },
  { id: 'accommodation', title: 'Focus an eye', area: 'Senses', about: 'Bring an object closer, add years, add a lens.', minutes: 6 },
  { id: 'glucose', title: 'Four hours after a glucose drink', area: 'Hormones', about: 'Lower insulin sensitivity and watch the curve change.', minutes: 7 },
  { id: 'menstrual-cycle', title: 'Four hormones, one month', area: 'Hormones', about: 'Move through the cycle and see what each hormone is doing.', minutes: 6 },
]
export const lesson = (id: string) => LESSONS.find((l) => l.id === id)
