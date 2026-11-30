import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useRef } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text as RNText,
  View,
  type ScrollViewInstance,
  type TextStyle,
  useColorScheme,
} from 'react-native';

import { tr } from '@/i18n';
import { rnTextScale } from '@/settings/apply';
import { useSettings } from '@/settings/store';
import { dayChipParts, formatLongDay } from '@/time/tz';

import { useColors, useReduceMotion } from './theme';
import { useTopTabBarInset } from './topTabBar';

type DayNavProps = {
  /** `key` as in `dayKey.ts`; `date` is null for a day of a trip planned by number of days. */
  days: { key: string; date: string | null }[];
  index: number;
  /** The actual current date (may not be the selected one). */
  today: string;
  onSelect: (index: number) => void;
};

/** React Native text that follows the system size, or the app's own text size when it overrides it. */
function useScaledText() {
  const { textSize, boldText } = useSettings();
  const scale = rnTextScale(textSize);
  return (size: number, weight: TextStyle['fontWeight'] = '400'): TextStyle => ({
    fontSize: size * (scale ?? 1),
    fontWeight: boldText && (weight === '400' || weight === '600') ? '700' : weight,
  });
}

/** iOS headers are translucent and React Native views start under them; native lists inset themselves. */
function useTopInset(): number {
  const header = useHeaderHeight() + useTopTabBarInset();
  return Platform.OS === 'ios' ? header : 0;
}

function dayLabel(date: string | null, number: number, total: number, isToday: boolean) {
  const of = tr('common.dayNOfTotal', { n: number, total });
  return `${date ? `${formatLongDay(date)}, ${of}` : of}${isToday ? `, ${tr('common.today')}` : ''}`;
}

/**
 * Day navigation on Today: one chip per day, scrolled so the selected day stays in view. The selected day is filled
 * in the accent; the actual current day keeps an accent dot, so "selected" and "today" read apart.
 */
export function DayStrip({
  days,
  index,
  today,
  onSelect,
  insetHeader = true,
}: DayNavProps & { insetHeader?: boolean }) {
  const colors = useColors();
  const text = useScaledText();
  const reduceMotion = useReduceMotion();
  const { textSize } = useSettings();
  const scroller = useRef<ScrollViewInstance>(null);
  const top = useTopInset();
  // The dark-mode accent is a light teal: black on it, white on the light-mode teal (both ≥ 4.5:1).
  const onTint = useColorScheme() === 'dark' ? '#000000' : '#FFFFFF';
  const offsets = useRef<number[]>([]);

  useEffect(() => {
    const x = offsets.current[index];
    if (x != null) scroller.current?.scrollTo({ x: Math.max(0, x - 96), animated: !reduceMotion });
  }, [index, reduceMotion]);

  return (
    <View
      style={[
        styles.bar,
        { paddingTop: insetHeader ? top : 0, backgroundColor: colors.background, borderBottomColor: colors.border },
      ]}>
      <ScrollView
        ref={scroller}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.strip}
        accessibilityRole="tablist">
        {days.map(({ key, date }, i) => {
          const selected = i === index;
          const isToday = date === today;
          // Without a date the chip shows the day's number.
          const p = date ? dayChipParts(date) : { weekday: tr('dayNav.day'), day: String(i + 1), month: '' };
          const fg = selected ? onTint : colors.text;
          return (
            <Pressable
              key={key}
              onLayout={(e) => (offsets.current[i] = e.nativeEvent.layout.x)}
              onPress={() => onSelect(i)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              accessibilityLabel={dayLabel(date, i + 1, days.length, isToday)}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: selected ? colors.tint : colors.card, opacity: pressed ? 0.7 : 1 },
              ]}>
              <RNText
                allowFontScaling={rnTextScale(textSize) == null}
                style={[text(13, '600'), { color: selected ? fg : colors.secondary }]}>
                {p.weekday}
              </RNText>
              <RNText
                allowFontScaling={rnTextScale(textSize) == null}
                style={[text(22, '600'), styles.number, { color: fg }]}>
                {p.day}
              </RNText>
              <RNText
                allowFontScaling={rnTextScale(textSize) == null}
                style={[text(13), { color: selected ? fg : colors.secondary }]}>
                {p.month}
              </RNText>
              <View
                style={[styles.dot, { backgroundColor: isToday ? (selected ? onTint : colors.tint) : 'transparent' }]}
              />
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { borderBottomWidth: StyleSheet.hairlineWidth },
  strip: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
  chip: { minWidth: 56, minHeight: 48, paddingHorizontal: 12, paddingTop: 8, borderRadius: 16, alignItems: 'center' },
  number: { fontVariant: ['tabular-nums'] },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 4, marginBottom: 8 },
});
