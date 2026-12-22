/**
 * Déclarations de types locales temporaires pour vérifier `src/ui/*.tsx`
 * avec `bun check` tant que le projet Expo/React Native n'a pas encore exécuté
 * `npx expo install react react-native`.
 *
 * À SUPPRIMER dès que `react`, `@types/react` et `react-native` sont installés.
 */
declare module 'react' {
  export type ReactNode =
    | string
    | number
    | boolean
    | null
    | undefined
    | ReactElement
    | readonly ReactNode[];

  export interface ReactElement {
    readonly type: unknown;
    readonly props: unknown;
    readonly key: string | number | null;
  }

  export function useState<T>(
    initialState: T | (() => T),
  ): [T, (next: T | ((prev: T) => T)) => void];
  export function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  export function useCallback<T extends (...args: never[]) => unknown>(
    callback: T,
    deps: readonly unknown[],
  ): T;
}

declare module 'react/jsx-runtime' {
  import type { ReactElement } from 'react';
  export namespace JSX {
    interface Element extends ReactElement {}
    interface IntrinsicAttributes {
      key?: string | number | null | undefined;
    }
  }
  export function jsx(type: unknown, props: Record<string, unknown>, key?: string | number): ReactElement;
  export function jsxs(type: unknown, props: Record<string, unknown>, key?: string | number): ReactElement;
  export const Fragment: symbol;
}

declare module 'react-native' {
  import type { ReactElement, ReactNode } from 'react';

  export interface ViewStyle {
    flex?: number;
    flexDirection?: 'row' | 'column';
    flexWrap?: 'wrap' | 'nowrap';
    alignItems?: 'flex-start' | 'center' | 'flex-end' | 'stretch';
    justifyContent?: 'flex-start' | 'center' | 'flex-end' | 'space-between' | 'space-around';
    padding?: number;
    paddingHorizontal?: number;
    paddingVertical?: number;
    marginBottom?: number;
    marginTop?: number;
    marginRight?: number;
    gap?: number;
    backgroundColor?: string;
    borderColor?: string;
    borderWidth?: number;
    borderRadius?: number;
    width?: number | string;
    minHeight?: number;
    opacity?: number;
  }

  export interface TextStyle extends ViewStyle {
    color?: string;
    fontSize?: number;
    fontWeight?: '400' | '500' | '600' | '700' | 'bold';
    textAlign?: 'left' | 'center' | 'right';
  }

  export type NamedStyles<T> = { [P in keyof T]: ViewStyle | TextStyle };

  export interface StyleSheetStatic {
    create<T extends NamedStyles<T>>(styles: T): T;
  }

  export const StyleSheet: StyleSheetStatic;

  export interface ViewProps {
    style?: ViewStyle | readonly (ViewStyle | false | null | undefined)[];
    children?: ReactNode;
    testID?: string;
  }
  export interface TextProps {
    style?: TextStyle | readonly (TextStyle | false | null | undefined)[];
    children?: ReactNode;
    numberOfLines?: number;
  }
  export interface PressableProps {
    style?: ViewStyle | readonly (ViewStyle | false | null | undefined)[];
    onPress?: () => void;
    disabled?: boolean;
    accessibilityLabel?: string;
    children?: ReactNode;
  }
  export interface ScrollViewProps {
    style?: ViewStyle;
    contentContainerStyle?: ViewStyle;
    children?: ReactNode;
  }
  export interface ModalProps {
    visible: boolean;
    transparent?: boolean;
    animationType?: 'none' | 'slide' | 'fade';
    onRequestClose?: () => void;
    children?: ReactNode;
  }

  export function View(props: ViewProps): ReactElement;
  export function Text(props: TextProps): ReactElement;
  export function Pressable(props: PressableProps): ReactElement;
  export function ScrollView(props: ScrollViewProps): ReactElement;
  export function Modal(props: ModalProps): ReactElement;
}
