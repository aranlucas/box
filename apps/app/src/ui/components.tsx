import { LegendList, type LegendListRenderItemProps } from '@legendapp/list/react-native';
import type { BoxRow } from '@box/api';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  RefreshControl,
  Text,
  TextInput,
  View,
  type ScrollViewProps,
  type ViewStyle,
} from 'react-native';
import { KeyboardAwareScrollView, KeyboardStickyView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { styles } from './styles';
import { colors, space } from './theme';

type Refresh = {
  /** Enables pull-to-refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
};

/**
 * The stack header already sits below the status bar, so screens under it must not add the top
 * inset again (a second inset leaves a blank band that clips scrolled content). Pass `safeTop`
 * only on screens with `headerShown: false`.
 */
const edges = (safeTop: boolean) =>
  safeTop ? (['top', 'left', 'right'] as const) : (['left', 'right'] as const);

/** Scrolling behaviour shared by every screen. */
function useScrolling({ onRefresh, refreshing = false }: Refresh, hasFooter = false) {
  const insets = useSafeAreaInsets();
  return {
    // Keep the last buttons clear of the gesture bar / home indicator (the footer does that itself).
    bottom: { paddingBottom: space(4) + (hasFooter ? 0 : insets.bottom) },
    props: {
      keyboardShouldPersistTaps: 'handled',
      // Web also emits scroll events when the browser brings a focused field into view.
      keyboardDismissMode: Platform.OS === 'web' ? 'none' : 'on-drag',
      refreshControl: onRefresh ? (
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.kraft}
          colors={[colors.kraft]}
        />
      ) : undefined,
    } satisfies ScrollViewProps,
  };
}

type ScreenProps = Refresh & {
  children: ReactNode;
  safeTop?: boolean;
  /** Pinned below the scrolling content, e.g. a save bar. */
  footer?: ReactNode;
};

/**
 * Page body: a centred column that scrolls. A focused field is scrolled clear of the keyboard, and
 * the footer rides on top of it. Android apps are edge-to-edge, so the window no longer resizes for
 * the keyboard by itself.
 */
export function Screen({ children, safeTop = false, footer, ...refresh }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const scrolling = useScrolling(refresh, !!footer);
  const [footerHeight, setFooterHeight] = useState(0);
  return (
    <SafeAreaView style={styles.screen} edges={edges(safeTop)}>
      <KeyboardAwareScrollView
        {...scrolling.props}
        // Stop scrolling once the field clears the footer, which sits on the keyboard.
        bottomOffset={space(4) + (footer ? footerHeight : 0)}
        contentContainerStyle={[styles.scroll, scrolling.bottom]}
      >
        <View style={styles.column}>{children}</View>
      </KeyboardAwareScrollView>
      {footer ? (
        // Open, the keyboard covers the gesture bar, so drop the inset the footer keeps clear of it.
        <KeyboardStickyView offset={{ opened: insets.bottom }}>
          <View
            style={[styles.footer, { paddingBottom: space(3) + insets.bottom }]}
            onLayout={(event) => {
              setFooterHeight(event.nativeEvent.layout.height);
            }}
          >
            <View style={styles.footerColumn}>{footer}</View>
          </View>
        </KeyboardStickyView>
      ) : null}
    </SafeAreaView>
  );
}

type ListScreenProps<T> = Refresh & {
  /** Everything above the rows. Pass an element, so its inputs keep focus between renders. */
  header: ReactElement;
  data: readonly T[];
  keyExtractor: (item: T) => string;
  renderItem: (props: LegendListRenderItemProps<T>) => ReactNode;
};

/** A <Screen> whose body is a long list: rows are rendered as they scroll into view. */
export function ListScreen<T>({
  header,
  data,
  keyExtractor,
  renderItem,
  ...refresh
}: ListScreenProps<T>) {
  const scrolling = useScrolling(refresh);
  // The list stays full width so the whole window scrolls on web; the header and each row sit in
  // the page column. Padding the list can't centre them: LegendList's web build hands
  // contentContainerStyle to a plain <div> (so `paddingHorizontal` is dropped) and pins rows at
  // left/right 0.
  return (
    <SafeAreaView style={styles.screen} edges={edges(true)}>
      <LegendList
        {...scrolling.props}
        recycleItems
        data={data}
        keyExtractor={keyExtractor}
        renderItem={(props) => <View style={styles.listColumn}>{renderItem(props)}</View>}
        ItemSeparatorComponent={RowGap}
        ListHeaderComponent={<View style={styles.listColumn}>{header}</View>}
        ListHeaderComponentStyle={styles.listHeader}
        contentContainerStyle={styles.listContent}
        ListFooterComponent={<View style={scrolling.bottom} />}
      />
    </SafeAreaView>
  );
}

function RowGap() {
  return <View style={styles.rowGap} />;
}

/** A screen that is still fetching what it shows. */
export function LoadingScreen({ safeTop = false }: { safeTop?: boolean }) {
  return (
    <Screen safeTop={safeTop}>
      <ActivityIndicator color={colors.kraft} style={styles.loading} accessibilityLabel="Loading" />
    </Screen>
  );
}

const buttonVariants = {
  primary: { bg: colors.ink, fg: '#fff', border: colors.ink },
  secondary: { bg: colors.card, fg: colors.ink, border: colors.line },
  ghost: { bg: 'transparent', fg: colors.kraftDark, border: 'transparent' },
  danger: { bg: colors.card, fg: colors.red, border: colors.redSoft },
};

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: keyof typeof buttonVariants;
  busy?: boolean;
  disabled?: boolean;
  big?: boolean;
};

export function Button({
  label,
  onPress,
  variant = 'primary',
  busy = false,
  disabled = false,
  big = false,
}: ButtonProps) {
  const v = buttonVariants[variant];
  const inactive = disabled || busy;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: inactive, busy }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        big && styles.buttonBig,
        { backgroundColor: v.bg, borderColor: v.border },
        inactive && styles.inactive,
        pressed && styles.pressed,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={v.fg} />
      ) : (
        <Text style={[styles.buttonText, big && styles.buttonTextBig, { color: v.fg }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

/** A header action shown as an icon alone; `label` is what a screen reader says. */
export function IconButton({
  symbol,
  label,
  onPress,
  tint = colors.kraftDark,
}: {
  symbol: SymbolViewProps['name'];
  label: string;
  onPress: () => void;
  tint?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
    >
      <SymbolView
        name={symbol}
        tintColor={tint}
        size={24}
        aria-hidden
        importantForAccessibility="no-hide-descendants"
      />
    </Pressable>
  );
}

/** A text-only action for the edge of a row ("Remove", "Disconnect"); padded out to a full tap target. */
export function LinkButton({
  label,
  onPress,
  tone = 'accent',
}: {
  label: string;
  onPress: () => void;
  tone?: 'accent' | 'danger';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={[styles.linkText, tone === 'danger' && styles.linkDanger]}>{label}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  style,
  ...input
}: ComponentProps<typeof TextInput> & { label?: string }) {
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[styles.input, style]}
        {...input}
      />
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

const bannerTones = {
  info: { bg: colors.kraftSoft, fg: colors.kraftDark },
  error: { bg: colors.redSoft, fg: colors.red },
  success: { bg: colors.greenSoft, fg: colors.green },
};

export function Banner({
  tone = 'info',
  children,
}: {
  tone?: keyof typeof bannerTones;
  children: ReactNode;
}) {
  const { bg, fg } = bannerTones[tone];
  return (
    // Errors are announced by screen readers as soon as they appear.
    <View
      style={[styles.banner, { backgroundColor: bg }]}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
    >
      <Text style={[styles.bannerText, { color: fg }]}>{children}</Text>
    </View>
  );
}

/** The small green pill on boxes that have been unpacked. */
export function UnpackedBadge() {
  return <Text style={styles.badge}>Unpacked</Text>;
}

/** The line above a box's title: its room, and whether it has been unpacked. Nothing when there is neither. */
export function BoxKicker({ box }: { box: Pick<BoxRow, 'room' | 'status'> }) {
  if (!box.room && box.status === 'packed') {
    return null;
  }
  return (
    <View style={styles.row}>
      {box.room ? <Text style={styles.kicker}>{box.room}</Text> : null}
      {box.status === 'unpacked' ? <UnpackedBadge /> : null}
    </View>
  );
}
