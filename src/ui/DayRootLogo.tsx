import { Image } from 'react-native';

export function DayRootLogo({ size }: { readonly size: number }) {
  return (
    <Image
      accessible={false}
      source={require('../../assets/brand/mark.png')}
      style={{ width: size, height: size, borderRadius: size * 0.22 }}
    />
  );
}
