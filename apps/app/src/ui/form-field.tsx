import {
  useController,
  type Control,
  type FieldValues,
  type Path,
  type RegisterOptions,
} from 'react-hook-form';
import { Text, View, type TextInputProps, type ViewStyle } from 'react-native';

import { Field } from './components';
import { styles } from './styles';

type Props<T extends FieldValues> = Omit<TextInputProps, 'value' | 'onChangeText' | 'onBlur'> & {
  control: Control<T>;
  name: Path<T>;
  rules?: RegisterOptions<T, Path<T>>;
  label?: string;
  containerStyle?: ViewStyle;
};

/** A text Field bound to react-hook-form, showing the field's validation message. */
export function FormField<T extends FieldValues>({
  control,
  name,
  rules,
  containerStyle,
  ...props
}: Props<T>) {
  const {
    field: { ref, value, onChange, onBlur },
    fieldState,
  } = useController({ control, name, rules });
  return (
    <View style={[styles.field, containerStyle]}>
      <Field {...props} ref={ref} value={value} onChangeText={onChange} onBlur={onBlur} />
      {fieldState.error?.message ? (
        <Text style={styles.error} accessibilityRole="alert">
          {fieldState.error.message}
        </Text>
      ) : null}
    </View>
  );
}
