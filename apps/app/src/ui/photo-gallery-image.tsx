import { useQuery } from '@tanstack/react-query';
import { authHeader } from '@/lib/auth';
import { Image } from 'expo-image';
import type { Ref } from 'react';

import { photoUrl, type Photo } from '@/lib/api';

type PhotoSize = { width: number; height: number };

export type PhotoGalleryViewerHandle = { goTo: (index: number) => void };

export type PhotoGalleryViewerProps = {
  ref: Ref<PhotoGalleryViewerHandle>;
  photos: Photo[];
  initialIndex: number;
  index: number;
  size: PhotoSize;
  onSelect: (index: number) => void;
};

export function usePhotoSource(id: string) {
  const { data: headers } = useQuery({
    queryKey: ['photo-session'],
    queryFn: authHeader,
    gcTime: 0,
  });
  return headers ? { uri: photoUrl(id), headers } : null;
}

export function PhotoGalleryImage({
  photo,
  size,
  active,
}: {
  photo: Photo;
  size: PhotoSize;
  active: boolean;
}) {
  return (
    <Image
      source={usePhotoSource(photo.id)}
      style={size}
      alt={active ? 'Box contents' : ''}
      contentFit="contain"
      cachePolicy="none"
      recyclingKey={photo.id}
    />
  );
}
