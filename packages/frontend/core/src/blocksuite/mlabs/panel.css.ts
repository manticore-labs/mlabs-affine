import { cssVarV2 } from '@toeverything/theme/v2';
import { keyframes, style } from '@vanilla-extract/css';

export const body = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 16,
  padding: '4px 2px 8px',
  color: cssVarV2('text/primary'),
  // Keep inner content from forcing modal past viewport without scroll.
  minHeight: 0,
});

export const lead = style({
  margin: 0,
  fontSize: 13,
  lineHeight: '20px',
  color: cssVarV2('text/secondary'),
});

export const error = style({
  margin: 0,
  padding: '8px 10px',
  borderRadius: 8,
  fontSize: 13,
  lineHeight: '20px',
  color: cssVarV2('status/error'),
  background: cssVarV2('layer/background/error'),
});

export const notice = style({
  margin: 0,
  padding: '8px 10px',
  borderRadius: 8,
  fontSize: 13,
  lineHeight: '20px',
  color: cssVarV2('text/primary'),
  background: cssVarV2('layer/background/secondary'),
  boxShadow: `inset 0 0 0 1px ${cssVarV2('layer/insideBorder/border')}`,
});

export const section = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
});

export const sectionTitle = style({
  margin: 0,
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: '0.02em',
  textTransform: 'uppercase',
  color: cssVarV2('text/secondary'),
});

export const field = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
  fontSize: 13,
});

export const actions = style({
  display: 'flex',
  flexWrap: 'wrap',
  gap: 8,
  justifyContent: 'flex-end',
});

export const list = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 8,
  margin: 0,
  padding: 0,
  listStyle: 'none',
});

export const empty = style({
  margin: 0,
  fontSize: 13,
  color: cssVarV2('text/secondary'),
});

export const item = style({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 12,
  padding: '10px 12px',
  borderRadius: 10,
  background: cssVarV2('layer/background/secondary'),
  minWidth: 0,
  maxWidth: '100%',
});

export const itemMeta = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 2,
  minWidth: 0,
  flex: 1,
});

export const itemName = style({
  fontSize: 13,
  fontWeight: 500,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
});

const spin = keyframes({
  to: { transform: 'rotate(360deg)' },
});

export const statusSpinner = style({
  width: 12,
  height: 12,
  flexShrink: 0,
  borderRadius: '50%',
  border: '2px solid currentColor',
  borderRightColor: 'transparent',
  animation: `${spin} 0.8s linear infinite`,
});

export const itemStatus = style({
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: 6,
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  whiteSpace: 'normal',
  overflowWrap: 'anywhere',
});

export const itemActions = style({
  display: 'flex',
  gap: 6,
  flexShrink: 0,
});

export const uploadRow = style({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8,
});

export const fileName = style({
  fontSize: 12,
  color: cssVarV2('text/secondary'),
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  maxWidth: 220,
});

export const loading = style({
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 13,
  color: cssVarV2('text/secondary'),
});

export const tabList = style({
  display: 'flex',
  gap: 8,
  marginBottom: 4,
});

export const tabTrigger = style({
  fontSize: 13,
  fontWeight: 500,
  padding: '6px 10px',
  borderRadius: 8,
  border: 'none',
  cursor: 'pointer',
  background: cssVarV2('layer/background/secondary'),
  color: cssVarV2('text/secondary'),
  selectors: {
    '&[data-state="active"]': {
      background: cssVarV2('layer/background/primary'),
      color: cssVarV2('text/primary'),
      boxShadow: `inset 0 0 0 1px ${cssVarV2('layer/insideBorder/border')}`,
    },
    '&:disabled': {
      opacity: 0.5,
      cursor: 'not-allowed',
    },
  },
});

export const textarea = style({
  width: '100%',
  minHeight: 96,
  padding: '8px 10px',
  borderRadius: 8,
  border: `1px solid ${cssVarV2('layer/insideBorder/border')}`,
  fontSize: 13,
  lineHeight: '20px',
  fontFamily: 'inherit',
  color: cssVarV2('text/primary'),
  background: cssVarV2('layer/background/primary'),
  resize: 'vertical',
  boxSizing: 'border-box',
});

export const answerBox = style({
  display: 'flex',
  flexDirection: 'column',
  gap: 10,
  marginTop: 4,
});

export const answerText = style({
  margin: 0,
  fontSize: 13,
  lineHeight: '20px',
  whiteSpace: 'pre-wrap',
  color: cssVarV2('text/primary'),
});
