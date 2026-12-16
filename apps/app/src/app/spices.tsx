import {
  LETTER_CASES,
  SPICE_FONT_IDS,
  SPICE_FONTS,
  spiceLayout,
  type LetterCase,
  type SpiceLabel,
} from '@box/label';
import { useMutation } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { api, type FormDataPhoto, type House } from '@/lib/api';
import { takeBoxPhoto } from '@/lib/photo';
import { useSession } from '@/lib/session';
import { useSpiceStyle, type SpiceStyle } from '@/lib/spice-style';
import { Banner, Button, Card, Field, LoadingScreen, Screen } from '@/ui/components';
import { PrintControls } from '@/ui/print-controls';
import { PrinterButton, PrinterSheet } from '@/ui/printer-bar';
import { styles } from '@/ui/styles';
import { colors, radius, space, TAP } from '@/ui/theme';

const CASE_NAMES: Record<LetterCase, string> = { upper: 'ABC', title: 'Abc', lower: 'abc' };

export default function SpicesScreen() {
  const { house: requested } = useLocalSearchParams<{ house?: string }>();
  const session = useSession();
  const { style } = useSpiceStyle();
  if (session.status === 'loading' || !style) {
    return <LoadingScreen />;
  }
  const house =
    session.status === 'signed-in'
      ? (session.houses.find((h) => h.id === requested) ?? session.house)
      : undefined;
  if (!house) {
    return (
      <Screen>
        <Banner>Pick a house first.</Banner>
      </Screen>
    );
  }
  return <SpiceLabels house={house} style={style} />;
}

/** Print spice-jar labels in the style of the jars already on the rack, matched from a photo. */
function SpiceLabels({ house, style }: { house: House; style: SpiceStyle }) {
  const { setStyle } = useSpiceStyle();
  const [name, setName] = useState('');
  const [printerOpen, setPrinterOpen] = useState(false);
  const label: SpiceLabel = { kind: 'spice', name, ...style };
  const layout = spiceLayout(label);

  const match = useMutation({
    mutationFn: async (source: 'camera' | 'library') => {
      const photo: FormDataPhoto | null = await takeBoxPhoto(source);
      return photo ? api.matchSpiceFont(house.id, photo) : undefined;
    },
    onSuccess: (found) => {
      if (!found) {
        return;
      }
      setStyle({ font: found.font, letterCase: found.letterCase });
      // A name read off the jar is a head start, but never overwrites one being typed.
      if (found.name && !name.trim()) {
        setName(found.name);
      }
    },
  });

  return (
    <Screen>
      <Stack.Screen
        options={{
          headerRight: () => (
            <PrinterButton
              houseId={house.id}
              onPress={() => {
                setPrinterOpen(true);
              }}
            />
          ),
        }}
      />
      <PrinterSheet
        houseId={house.id}
        visible={printerOpen}
        onClose={() => {
          setPrinterOpen(false);
        }}
      />

      <Card>
        <Text style={styles.h2} accessibilityRole="header">
          Match your jars
        </Text>
        <Text style={styles.muted}>
          Photograph a jar whose label you like. The closest of the fonts below is picked for you.
          It’s a close match, not an exact copy: the printer has six fonts.
        </Text>
        <View style={s.row}>
          <Button
            label="Take a photo"
            variant="secondary"
            busy={match.isPending && match.variables === 'camera'}
            disabled={match.isPending}
            onPress={() => {
              match.mutate('camera');
            }}
          />
          <Button
            label="Choose a photo"
            variant="ghost"
            busy={match.isPending && match.variables === 'library'}
            disabled={match.isPending}
            onPress={() => {
              match.mutate('library');
            }}
          />
        </View>
        {match.data ? (
          <Banner tone="success">
            Matched {SPICE_FONTS[match.data.font].name}, {CASE_NAMES[match.data.letterCase]}.
          </Banner>
        ) : null}
        {match.error ? <Banner tone="error">{match.error.message}</Banner> : null}
      </Card>

      <Card>
        <Field
          label="Spice"
          value={name}
          onChangeText={setName}
          placeholder="e.g. Smoked paprika"
          autoCapitalize="words"
          returnKeyType="done"
        />
        {layout.fits ? null : (
          <Text style={styles.error}>Too long to read at this size. Try a shorter name.</Text>
        )}
        <Choices
          label="Font"
          options={SPICE_FONT_IDS.map((font) => ({ value: font, text: SPICE_FONTS[font].name }))}
          selected={style.font}
          onSelect={(font) => {
            setStyle({ ...style, font });
          }}
        />
        <Choices
          label="Letters"
          options={LETTER_CASES.map((letterCase) => ({
            value: letterCase,
            text: CASE_NAMES[letterCase],
          }))}
          selected={style.letterCase}
          onSelect={(letterCase) => {
            setStyle({ ...style, letterCase });
          }}
        />
      </Card>

      <Card style={s.center}>
        <PrintControls
          houseId={house.id}
          preview={label}
          toPrint={() => Promise.resolve(label)}
          hasEdits={false}
          saveError={null}
        />
      </Card>
    </Screen>
  );
}

function Choices<T extends string>({
  label,
  options,
  selected,
  onSelect,
}: {
  label: string;
  options: { value: T; text: string }[];
  selected: T;
  onSelect: (value: T) => void;
}) {
  return (
    <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.label}>{label}</Text>
      <View style={s.wrap}>
        {options.map((option) => {
          const on = option.value === selected;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              onPress={() => {
                onSelect(option.value);
              }}
              style={({ pressed }) => [s.chip, on && s.chipOn, pressed && styles.pressed]}
            >
              <Text style={[s.chipText, on && s.chipTextOn]}>{option.text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  center: { alignItems: 'center' },
  choices: { gap: space(2) },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space(2) },
  chip: {
    minHeight: TAP,
    justifyContent: 'center',
    paddingHorizontal: space(3),
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.card,
  },
  chipOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  chipText: { fontSize: 15, color: colors.ink },
  chipTextOn: { color: '#fff', fontWeight: '700' },
});
