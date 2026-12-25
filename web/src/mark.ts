/**
 * pulse's seal: 息, breath, which is written as "nose" over "heart". Outlined
 * from Noto Serif JP Bold (SIL Open Font License) in a square of 100.
 */
export const IKI =
  'M17.9 13.2V7.8L31.3 13.2H77.7V16.3H30.5V61.5Q30.5 62.2 28.9 63.1Q27.4 64.1 24.9 64.9Q22.5 65.6 19.9 65.6H17.9ZM22.9 41.5H76.4V44.7H22.9ZM22.9 27.2H76.4V30.3H22.9ZM22.9 56H76.4V59.1H22.9ZM70.2 13.2H69.1L75.1 6.7L87.3 16.1Q86.9 16.8 85.8 17.4Q84.6 18.1 83 18.4V62.1Q82.9 62.5 81.1 63.3Q79.3 64.1 76.9 64.8Q74.5 65.4 72.2 65.4H70.2ZM43.7 0 63.1 3.1Q62.8 4.5 61.6 5.2Q60.4 5.9 58.7 6Q57.1 7.3 54.9 9Q52.7 10.7 50.5 12.2Q48.3 13.8 46.7 15H41.3Q41.8 12.1 42.5 7.7Q43.2 3.4 43.7 0ZM42.1 62.3Q49.9 63 54.4 65.2Q59 67.3 61.1 70Q63.2 72.8 63.3 75.5Q63.3 78.1 61.9 80Q60.5 81.8 58.1 82.2Q55.6 82.6 52.7 80.7Q52 77.5 50.2 74.2Q48.4 71 46.1 68Q43.8 65.1 41.4 63ZM73.4 68.1Q82.8 69.8 88.5 72.8Q94.3 75.9 97 79.4Q99.6 83 99.9 86.4Q100.3 89.8 98.7 92.1Q97.2 94.4 94.5 94.9Q91.8 95.4 88.4 93.2Q87.4 88.9 85.1 84.4Q82.7 79.9 79.4 75.9Q76 71.8 72.6 68.9ZM26.5 65.8 42.3 67.1Q42 69.3 38.9 69.8V86.8Q38.9 87.9 39.6 88.3Q40.4 88.7 43.2 88.7H55.2Q58.4 88.7 61.1 88.7Q63.8 88.7 65 88.6Q66.3 88.5 66.9 88.2Q67.5 87.9 68.1 87.2Q69 85.9 70.2 82.9Q71.5 79.9 73 75.5H74.2L74.4 87.4Q77.1 88.4 78.1 89.5Q79 90.6 79 92.4Q79 94.4 77.8 95.8Q76.7 97.3 74 98.2Q71.3 99.1 66.3 99.5Q61.4 100 53.9 100H40.8Q35 100 31.9 99.1Q28.8 98.2 27.6 96Q26.5 93.8 26.5 89.5ZM16.3 67.7 17.7 67.8Q20 74.8 19.4 80.3Q18.9 85.7 16.5 89.3Q14.1 92.9 11.2 94.5Q8.1 96.2 4.8 95.4Q1.5 94.7 0.3 91.6Q-0.6 88.6 1 86.3Q2.5 84.1 5.1 82.9Q7.6 81.8 10 79.6Q12.5 77.4 14.2 74.3Q16 71.3 16.3 67.7Z';

/** The seal's own red, cut in paper: the podcast's vermilion, by day and by night. */
export const VERMILION = { light: '#B5442E', dark: '#C24E36' };
const CUT = '#F7EEE4';

/** The seal as an SVG 40 units square, its edge cut by hand and its ink worn. */
export function markSvg(red: string, attributes = ''): string {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"${attributes}>` +
    '<filter id="worn" x="-10%" y="-10%" width="120%" height="120%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="3" result="grain"/>' +
    '<feColorMatrix in="grain" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -5 0 0 0 4.1" result="specks"/>' +
    '<feComposite in="SourceGraphic" in2="specks" operator="in"/></filter>' +
    '<g filter="url(#worn)">' +
    `<path fill="${red}" d="M2.6 2.9Q12 2.1 20.5 2.6T37.2 2.5Q37.9 11 37.4 20.4T37.6 37.3Q28 37.9 19.6 37.4T2.5 37.6Q2 28 2.6 19.5T2.6 2.9Z"/>` +
    `<rect x="5.4" y="5.4" width="29.2" height="29.2" rx="1.6" fill="none" stroke="${CUT}" stroke-width="1.1" stroke-opacity="0.75" stroke-dasharray="41 1.6 52 1.4"/>` +
    `<path fill="${CUT}" transform="translate(9.5 9.5) scale(0.21)" d="${IKI}"/></g></svg>`
  );
}
