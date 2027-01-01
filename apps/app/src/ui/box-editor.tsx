import { titleLayout, type LabelInput } from '@box/label';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { api, bagUrl, boxUrl, isApiError, type Bag, type Box, type Item } from '@/lib/api';
import { refreshHouseBoxes } from '@/lib/boxes';
import { confirm } from '@/lib/confirm';
import {
  afterContentsSave,
  afterSave,
  changes,
  hasChanges,
  newBag,
  newItem,
  nextBagCode,
  rebase,
  toDraft,
  type Draft,
  type Edit,
} from '@/lib/draft';
import { takeBoxPhoto } from '@/lib/photo';
import { queries } from '@/lib/queries';
import { count } from '@/lib/util';

import { Banner, BoxKicker, Button, Card, Field, Screen } from './components';
import { styles } from './styles';
import { Photos } from './photos';
import { PrintControls } from './print-controls';
import { PrinterButton, PrinterSheet } from './printer-bar';
import { colors, radius, space, TAP } from './theme';

// Android scrolls an overflowing single-line TextInput to its end, so long names show up
// clipped at the start ("ellow instant noodle bowl"). Let them wrap instead; Enter still
// just blurs, and pasted newlines are flattened by oneLine().
const wrapOnAndroid =
  Platform.OS === 'android'
    ? ({
        multiline: true,
        scrollEnabled: false,
        submitBehavior: 'blurAndSubmit',
        textAlignVertical: 'center',
      } as const)
    : {};
const oneLine = (text: string) => text.replaceAll(/[\r\n]+/g, ' ');
/** "12" → 12; anything that is not a positive whole number clears the quantity. */
const toQuantity = (text: string) => Number(text.replaceAll(/\D/g, '')) || null;

const FRESH_HINT = {
  '1': <Banner>Check the title and list, then print the label.</Banner>,
  'ai-failed': (
    <Banner tone="error">
      The photo was saved but the AI couldn’t read it. Add items by hand or try another photo.
    </Banner>
  ),
};
export type Fresh = keyof typeof FRESH_HINT;

/** The box as its house's members see it: everything is editable, and it can be printed. */
export function BoxEditor({ box, fresh }: { box: Box; fresh?: Fresh }) {
  const qc = useQueryClient();
  // Local edits plus the server version they started from; none = no unsaved changes.
  const [edit, setEdit] = useState<Edit>();
  const draft = edit?.draft ?? toDraft(box);
  const change = (fields: Partial<Draft>) => {
    setEdit((current) => ({ base: current?.base ?? box, draft: { ...draft, ...fields } }));
  };
  /** The edit to save, once it differs from what the server has. */
  const unsaved = edit && hasChanges(changes(edit)) ? edit : undefined;
  const [printerOpen, setPrinterOpen] = useState(false);

  /** The server returned a newer version of the box: show it, and refresh the lists it appears in. */
  function cache(next: Box) {
    qc.setQueryData(queries.box(box.id).queryKey, next);
    void refreshHouseBoxes(qc, next.house_id);
  }

  // Sends only what changed since editing started; the item list carries the version it was based on,
  // so it can't silently overwrite someone else's additions (server answers 409).
  const save = useMutation({
    mutationFn: async (submitted: Edit) => {
      const { base } = submitted;
      const { contents, meta } = changes(submitted);
      const withContents = contents
        ? await api.saveContents(base.id, contents.items, contents.bags, base.updated_at)
        : undefined;
      if (Object.keys(meta).length === 0) {
        return withContents ?? base;
      }
      try {
        return await api.updateBox(base.id, meta);
      } catch (error) {
        // The stored list has a new version; a retry from the old one would be refused as a conflict.
        if (withContents) {
          cache(withContents);
          setEdit((current) => current && afterContentsSave(current, submitted, withContents));
        }
        throw error;
      }
    },
    onSuccess: (next, saved) => {
      cache(next);
      setEdit((current) => afterSave(current, saved.draft, next));
    },
    onError: (error) =>
      isApiError(error, 409)
        ? qc.invalidateQueries({ queryKey: queries.box(box.id).queryKey })
        : undefined,
  });
  const conflict = isApiError(save.error, 409);
  /** The box with any pending edits saved first. */
  const saved = () => (unsaved ? save.mutateAsync(unsaved) : box);

  /** After a 409: throw away local edits and show the latest version. */
  function discard() {
    setEdit(undefined);
    save.reset();
  }

  const addPhoto = useMutation({
    mutationFn: async () => photographBox(await saved()),
    onSuccess: (result) => {
      if (result) {
        cache(result.box);
        setEdit((current) => current && rebase(current, result.box));
      }
    },
  });

  const setStatus = useMutation({
    mutationFn: () =>
      api.updateBox(box.id, { status: box.status === 'packed' ? 'unpacked' : 'packed' }),
    onSuccess: (next) => {
      cache(next);
      setEdit((current) => current && rebase(current, next));
    },
  });

  const remove = useMutation({
    mutationFn: async () => {
      if (
        !(await confirm(
          'Delete box',
          `Delete box #${box.number}? This cannot be undone.`,
          'Delete',
        ))
      ) {
        return false;
      }
      await api.deleteBox(box.id);
      return true;
    },
    onSuccess: (deleted) => {
      if (!deleted) {
        return;
      }
      qc.removeQueries({ queryKey: queries.box(box.id).queryKey });
      void refreshHouseBoxes(qc, box.house_id);
      router.replace('/');
    },
  });

  // A failed save shows in the save bar; don't repeat it under the button that triggered the save.
  const ownError = (error: Error | null) =>
    error && error !== save.error ? <Banner tone="error">{error.message}</Banner> : null;

  return (
    <Screen
      footer={
        unsaved ? (
          <>
            {save.error ? <Banner tone="error">{save.error.message}</Banner> : null}
            {conflict ? (
              <Button label="Discard my edits and reload" variant="secondary" onPress={discard} />
            ) : (
              <Button
                label="Save changes"
                busy={save.isPending}
                onPress={() => {
                  save.mutate(unsaved);
                }}
              />
            )}
          </>
        ) : undefined
      }
    >
      {/* The sheet lives in the screen, not in the native header that holds its button. */}
      <Stack.Screen
        options={{
          headerRight: () => (
            <PrinterButton
              houseId={box.house_id}
              onPress={() => {
                setPrinterOpen(true);
              }}
            />
          ),
        }}
      />
      <PrinterSheet
        houseId={box.house_id}
        visible={printerOpen}
        onClose={() => {
          setPrinterOpen(false);
        }}
      />
      {fresh ? FRESH_HINT[fresh] : null}

      <View style={styles.heading}>
        <BoxKicker box={box} />
        <TextInput
          value={draft.title}
          onChangeText={(title) => {
            change({ title: oneLine(title) });
          }}
          {...wrapOnAndroid}
          style={s.titleInput}
          accessibilityLabel="Box title"
          placeholder={`Box ${box.number}`}
          placeholderTextColor={colors.muted}
        />
        {titleLayout(draft.title).fits ? null : (
          <Text style={styles.error}>Too long for the label — it will be cut off.</Text>
        )}
      </View>

      <Card style={s.labelCard}>
        <PrintControls
          houseId={box.house_id}
          preview={{
            kind: 'box',
            number: box.number,
            title: draft.title || `Box ${box.number}`,
            url: boxUrl(box.id),
          }}
          toPrint={async () => {
            const current = await saved();
            return {
              kind: 'box',
              number: current.number,
              title: current.title,
              url: boxUrl(current.id),
            };
          }}
          hasEdits={!!unsaved}
          saveError={save.error}
        />
      </Card>

      <Card>
        <View style={styles.spread}>
          <Text style={styles.h2} accessibilityRole="header">
            Contents
          </Text>
          <Text style={styles.muted}>{count(draft.items.length, 'item')}</Text>
        </View>
        <ItemList items={draft.items} onChange={(items) => change({ items })} />
      </Card>

      {draft.bags.map((bag) => (
        <BagCard
          // The letter, not the id: saving gives every bag a new id, and remounting the card
          // mid "Save & print" would drop the print's progress and result.
          key={bag.code}
          box={box}
          bag={bag}
          onChange={(next) => {
            change({ bags: draft.bags.map((other) => (other.code === bag.code ? next : other)) });
          }}
          onRemove={() => {
            change({ bags: draft.bags.filter((other) => other.code !== bag.code) });
          }}
          hasEdits={!!unsaved}
          saved={saved}
          saveError={save.error}
        />
      ))}
      <AddBag
        code={edit ? nextBagCode(draft, edit.base) : nextBagCode(draft, box)}
        onAdd={(code) => {
          change({ bags: [...draft.bags, newBag(code)] });
        }}
      />

      <Card>
        <Field
          label="Room"
          value={draft.room}
          onChangeText={(room) => {
            change({ room });
          }}
          placeholder="e.g. Kitchen"
        />
        <Field
          label="Notes"
          value={draft.notes}
          onChangeText={(notes) => {
            change({ notes });
          }}
          placeholder="Fragile, open first…"
          multiline
          style={s.notes}
        />
      </Card>

      <Photos photos={box.photos} />
      <Button
        label="Add another photo"
        variant="secondary"
        busy={addPhoto.isPending}
        onPress={() => {
          addPhoto.mutate();
        }}
      />
      {addPhoto.data ? (
        <Banner tone="success">{addPhoto.data.message}</Banner>
      ) : (
        ownError(addPhoto.error)
      )}

      <View style={styles.spread}>
        <Button
          label={box.status === 'packed' ? 'Mark unpacked' : 'Mark packed'}
          variant="ghost"
          busy={setStatus.isPending}
          onPress={() => {
            setStatus.mutate();
          }}
        />
        <Button
          label="Delete box"
          variant="danger"
          busy={remove.isPending}
          onPress={() => {
            remove.mutate();
          }}
        />
      </View>
      {ownError(setStatus.error ?? remove.error)}
    </Screen>
  );
}

/** Save conflicts leave the camera closed. Only open it once the current box is available. */
async function photographBox(current: Box) {
  const photo = await takeBoxPhoto('camera');
  if (!photo) {
    return undefined;
  }
  const { box, aiFailed } = await api.addPhoto(current.id, photo);
  const message = aiFailed
    ? 'Photo saved, but the AI could not read it.'
    : `Photo added. ${count(box.items.length - current.items.length, 'new item')} found.`;
  return { box, message };
}

/** A bag packed in the box: its name, its own items, and its own label ("#14A"). */
function BagCard({
  box,
  bag,
  onChange,
  onRemove,
  hasEdits,
  saved,
  saveError,
}: {
  box: Box;
  bag: Bag;
  onChange: (bag: Bag) => void;
  onRemove: () => void;
  hasEdits: boolean;
  saved: () => Promise<Box> | Box;
  saveError: Error | null;
}) {
  const bagLabel = (number: number, name: string, boxId: string): LabelInput => ({
    kind: 'bag',
    number,
    bag: bag.code,
    title: name,
    url: bagUrl(boxId, bag.code),
  });
  /** An empty bag goes straight away; one with items asks first. */
  async function remove() {
    if (
      bag.items.length === 0 ||
      (await confirm(
        'Remove bag',
        `Remove bag #${box.number}${bag.code} and the ${count(bag.items.length, 'item')} in it?`,
        'Remove',
      ))
    ) {
      onRemove();
    }
  }
  return (
    <Card>
      <View style={styles.spread}>
        <Text style={styles.kicker}>Bag #{`${box.number}${bag.code}`}</Text>
        <Text style={styles.muted}>{count(bag.items.length, 'item')}</Text>
      </View>
      <TextInput
        value={bag.name}
        onChangeText={(name) => {
          onChange({ ...bag, name: oneLine(name) });
        }}
        {...wrapOnAndroid}
        style={s.bagName}
        accessibilityLabel={`Name of bag ${bag.code}`}
        placeholder="What’s in the bag? e.g. Bed frame screws"
        placeholderTextColor={colors.muted}
      />
      {titleLayout(bag.name).fits ? null : (
        <Text style={styles.error}>Too long for the label — it will be cut off.</Text>
      )}
      <ItemList
        items={bag.items}
        onChange={(items) => {
          onChange({ ...bag, items });
        }}
      />
      <View style={s.bagLabel}>
        <PrintControls
          houseId={box.house_id}
          preview={bagLabel(box.number, bag.name, box.id)}
          toPrint={async () => {
            const current = await saved();
            const printed = current.bags.find((other) => other.code === bag.code);
            if (!printed) {
              throw new Error(`Bag ${bag.code} was removed. Reload the box to see its bags.`);
            }
            return bagLabel(current.number, printed.name, current.id);
          }}
          hasEdits={hasEdits}
          saveError={saveError}
        />
      </View>
      <Button
        label="Remove bag"
        variant="ghost"
        onPress={() => {
          void remove();
        }}
      />
    </Card>
  );
}

function AddBag({ code, onAdd }: { code: string | undefined; onAdd: (code: string) => void }) {
  return code ? (
    <Button
      label="Add a bag inside this box"
      variant="secondary"
      onPress={() => {
        onAdd(code);
      }}
    />
  ) : (
    <Text style={styles.muted}>This box has bags A to Z, the most one box can hold.</Text>
  );
}

function ItemList({ items, onChange }: { items: Item[]; onChange: (items: Item[]) => void }) {
  const [newName, setNewName] = useState('');
  const setItem = (id: string, fields: Partial<Item>) => {
    onChange(items.map((item) => (item.id === id ? { ...item, ...fields } : item)));
  };
  function addItem() {
    const name = newName.trim();
    if (!name) {
      return;
    }
    onChange([...items, newItem(name)]);
    setNewName('');
  }

  return (
    <>
      {items.map((item) => (
        <View key={item.id} style={s.itemRow}>
          <TextInput
            value={item.name}
            onChangeText={(name) => {
              setItem(item.id, { name: oneLine(name) });
            }}
            {...wrapOnAndroid}
            accessibilityLabel="Item"
            style={[s.itemInput, s.itemName]}
          />
          <TextInput
            value={item.quantity ? String(item.quantity) : ''}
            onChangeText={(quantity) => {
              setItem(item.id, { quantity: toQuantity(quantity) });
            }}
            accessibilityLabel={`How many ${item.name}`}
            placeholder="qty"
            placeholderTextColor={colors.muted}
            keyboardType="number-pad"
            style={[s.itemInput, s.itemQuantity]}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${item.name}`}
            hitSlop={4}
            onPress={() => {
              onChange(items.filter((other) => other.id !== item.id));
            }}
            style={({ pressed }) => [s.remove, pressed && styles.pressed]}
          >
            <Text style={s.removeIcon}>×</Text>
          </Pressable>
        </View>
      ))}
      <View style={s.itemRow}>
        <TextInput
          value={newName}
          onChangeText={setNewName}
          onSubmitEditing={addItem}
          accessibilityLabel="New item"
          placeholder="Add an item…"
          placeholderTextColor={colors.muted}
          returnKeyType="done"
          submitBehavior="submit"
          style={[s.itemInput, s.itemName]}
        />
        <Button label="Add" variant="secondary" disabled={!newName.trim()} onPress={addItem} />
      </View>
    </>
  );
}

const s = StyleSheet.create({
  titleInput: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.ink,
    paddingVertical: space(1),
    borderBottomWidth: 2,
    borderBottomColor: colors.line,
  },
  labelCard: { alignItems: 'center' },
  bagLabel: { alignItems: 'center', gap: space(3) },
  bagName: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.ink,
    paddingVertical: space(1),
    borderBottomWidth: 2,
    borderBottomColor: colors.line,
  },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: space(2) },
  itemInput: {
    minHeight: TAP,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.sm,
    paddingHorizontal: space(3),
    paddingVertical: space(2),
    fontSize: 16,
    color: colors.ink,
    backgroundColor: colors.card,
  },
  // minWidth lets the field shrink on narrow web screens instead of pushing the row's buttons out of the card.
  itemName: { flex: 1, minWidth: 0 },
  itemQuantity: { width: 56, textAlign: 'center' },
  remove: { width: TAP, height: TAP, alignItems: 'center', justifyContent: 'center' },
  removeIcon: { fontSize: 22, color: colors.muted },
  notes: { minHeight: 72, paddingTop: space(3), textAlignVertical: 'top' },
});
