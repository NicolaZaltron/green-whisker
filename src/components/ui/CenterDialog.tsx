import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import type { Palette } from '../../theme/palette';
import { cardRadius, space } from '../../theme/tokens';

interface CenterDialogProps {
  visible: boolean;
  onClose: () => void;
  /** 'top' keeps the dialog high on the screen, so the keyboard does not cover it (default 'center') */
  position?: 'center' | 'top';
  children: React.ReactNode;
}

// Small dialog floating in the middle of the screen: tap outside or the system back closes it
export function CenterDialog({ visible, onClose, position = 'center', children }: CenterDialogProps) {
  const { colors } = useTheme();
  const styles = makeStyles(colors);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={[styles.overlay, position === 'top' && styles.overlayTop]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.box}>{children}</View>
      </View>
    </Modal>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: colors.overlay,
  },
  overlayTop: {
    justifyContent: 'flex-start',
    paddingTop: space.huge * 3,
  },
  box: {
    width: '100%',
    maxWidth: 420,
    borderRadius: cardRadius,
    overflow: 'hidden',
    backgroundColor: colors.background,
  },
});
