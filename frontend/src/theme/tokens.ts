/**
 * Earthfoam CRM Global Design Tokens — single source of truth.
 * Mirrors erp-web/src/app/components/ui/theme/tokens.js.
 * Updating a color here (and in index.css CSS vars) updates the entire CRM globally.
 */
export const colors = {
  brand: '#EA805C',
  brandHover: '#DE6C46',
  brandAlt: '#F67B71',
  brandTint: 'rgba(234, 128, 92, 0.10)',
  brandTintSubtle: 'rgba(234, 128, 92, 0.06)',
  brandSelected: 'rgba(234, 128, 92, 0.14)',

  ink: '#141617',
  text: '#3A3A3A',
  textMuted: '#6A6A6A',
  textOnBrand: '#FFFFFF',

  white: '#FFFFFF',
  surface: '#F0EFE5',
  surfaceMuted: '#F7F6F1',
  surfaceSubtle: '#FBFAF7',
  border: '#DDDDDD',
  borderSubtle: '#ECEBE4',
  borderStrong: '#8C8C8C',

  success: '#15803D',
  danger: '#D92D20',
  warning: '#D97706',
  info: '#0284C7',

  tonalBrandBg: '#FCE6DC',
  tonalBrandText: '#9A3D1C',
  tonalBrandSolid: '#BF5530',

  tonalSuccessBg: '#DCFCE7',
  tonalSuccessText: '#166534',
  tonalSuccessSolid: '#15803D',

  tonalDangerBg: '#FDE8E7',
  tonalDangerText: '#B42318',
  tonalDangerSolid: '#D92D20',

  tonalWarningBg: '#FEF3C7',
  tonalWarningText: '#92400E',

  tonalInfoBg: '#E0F2FE',
  tonalInfoText: '#075985',
};

export const radius = {
  sm: 8,
  md: 12,
  lg: 20,
  pill: 999,
};
