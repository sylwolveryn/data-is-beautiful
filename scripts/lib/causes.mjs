// Shared cause taxonomy. ids are "<group>.<cause>"; "*.unspecified" holds deaths known only at group level.
export const GROUPS = [
  { id: 'infectious', name: 'Infectious disease' }, { id: 'chronic', name: 'Chronic disease' }, { id: 'birth', name: 'Newborn & maternal' },
  { id: 'violence', name: 'War & violence' }, { id: 'abortion', name: 'Abortion' }, { id: 'hunger', name: 'Famine & hunger' },
  { id: 'accidents', name: 'Accidents & disasters' }, { id: 'suicide', name: 'Suicide' }, { id: 'other', name: 'Unclassified' },
];
const C = {
  infectious: { tb: 'Tuberculosis', pneumonia: 'Pneumonia & lower respiratory', influenza: 'Influenza pandemics', covid: 'COVID-19', hiv: 'HIV/AIDS', malaria: 'Malaria', diarrhoea: 'Diarrhoea & dysentery', cholera: 'Cholera', smallpox: 'Smallpox', plague: 'Plague', typhus: 'Typhus & typhoid', measles: 'Measles', yellowfever: 'Yellow fever', meningitis: 'Meningitis', hepatitis: 'Hepatitis', other: 'Other infections', unspecified: 'Endemic infections (not broken down)' },
  chronic: { heart: 'Heart & circulatory', stroke: 'Stroke', cancer: 'Cancer', lung: 'Chronic lung disease', diabetes: 'Diabetes', dementia: 'Dementia', kidney: 'Kidney disease', liver: 'Liver cirrhosis', oldage: 'Old age', other: 'Other chronic', unspecified: 'Chronic (not broken down)' },
  birth: { neonatal: 'Newborn deaths (first 28 days)', infant_any: 'Infant deaths under 1 (any cause)', maternal: 'Maternal deaths', stillborn: 'Stillborn & abortive (London bills)' },
  violence: { war: 'War & armed conflict', homicide: 'Homicide', terrorism: 'Terrorism', police: 'Police shootings' },
  abortion: { induced: 'Induced abortion' },
  hunger: { famine: 'Famine', malnutrition: 'Malnutrition' },
  accidents: { road: 'Road crashes', falls: 'Falls', drowning: 'Drowning', fire: 'Fire & heat', poison: 'Poisoning', disaster: 'Natural disasters', other: 'Other accidents', unspecified: 'Accidents (not broken down)' },
  suicide: { suicide: 'Suicide' },
  other: { unclassified: 'Unclassified' },
};
export const CAUSES = Object.entries(C).flatMap(([g, m]) => Object.entries(m).map(([k, name]) => ({ id: `${g}.${k}`, group: g, name })));
