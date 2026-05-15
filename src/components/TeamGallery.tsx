import React, { useState, useEffect } from 'react';
import { Camera, X, Loader2, Upload, MapPin, Clock } from 'lucide-react';
import { User, Photo, BingoBoard } from '../types';
import { photoService } from '../services/photoService';
import { bingoService } from '../services/bingoService';
import { DEFAULT_SITE_CONFIG, siteConfigService } from '../services/siteConfigService';
import { motion, AnimatePresence } from 'motion/react';

interface TeamGalleryProps {
  user: User;
}

const resizeImage = (file: File, maxWidth = 1024, maxHeight = 1024): Promise<string> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width > height) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Failed to get canvas context'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        
        resolve(canvas.toDataURL('image/jpeg', 0.7));
      };
      img.onerror = () => reject(new Error('Failed to load image'));
      img.src = event.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
};

export default function TeamGallery({ user }: TeamGalleryProps) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [boards, setBoards] = useState<BingoBoard[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPhoto, setSelectedPhoto] = useState<Photo | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [siteConfig, setSiteConfig] = useState(DEFAULT_SITE_CONFIG);

  useEffect(() => {
    const unsubscribePhotos = photoService.subscribeToPhotos((data) => {
      setPhotos(data);
      setLoading(false);
    });

    const unsubscribeBoards = bingoService.subscribeToBoards((data) => {
      setBoards(data);
    });

    const unsubscribeSite = siteConfigService.subscribeToSiteConfig(setSiteConfig);

    return () => {
      unsubscribePhotos();
      unsubscribeBoards();
      unsubscribeSite();
    };
  }, []);

  const handleGeneralUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsUploading(true);
    try {
      const highResBase64 = await resizeImage(file, 1024, 1024);
      const lowResBase64 = await resizeImage(file, 400, 400);

      await photoService.createPhoto({
        url: highResBase64,
        thumbnailUrl: lowResBase64,
        ownerId: user.id,
        ownerName: user.firstName ? `${user.firstName} ${user.lastName?.charAt(0) || ''}`.trim() : user.email.split('@')[0],
        timestamp: Date.now(),
        type: 'general'
      });
    } catch (error) {
      console.error('Upload failed', error);
      alert('Failed to upload photo.');
    } finally {
      setIsUploading(false);
    }
  };

  const topBingoPlayer = boards.length > 0 
    ? [...boards].sort((a, b) => b.completedCount - a.completedCount)[0]
    : null;

  return (
    <div className="max-w-6xl mx-auto p-4 md:p-8 min-h-[calc(100vh-64px)]">
      {topBingoPlayer && topBingoPlayer.completedCount > 0 && (
        <div className="bg-[#E6F0F6] border border-[#0066A1]/20 rounded-2xl p-4 mb-8 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#0066A1] rounded-full flex items-center justify-center text-white font-bold">
              {topBingoPlayer.userName[0].toUpperCase()}
            </div>
            <div>
              <p className="text-sm text-[#0066A1] font-medium uppercase tracking-wider">Bingo Leader</p>
              <p className="text-[#202124] font-medium">{topBingoPlayer.userName.split('@')[0]} is at {topBingoPlayer.completedCount}/25 tiles!</p>
            </div>
          </div>
        </div>
      )}

      <div className="flex justify-between items-center mb-8">
        <div>
          <h1 className="text-3xl font-medium text-[#202124]">Team Gallery</h1>
          <p className="text-[#5F6368]">{`Live feed from ${siteConfig.eventName}`}</p>
        </div>
        <label className={`flex items-center gap-2 px-6 py-3 rounded-full font-medium transition-colors shadow-md cursor-pointer ${
          isUploading ? 'bg-[#F1F3F4] text-[#5F6368]' : 'bg-[#0066A1] text-white hover:bg-[#00558A]'
        }`}>
          {isUploading ? <Loader2 className="animate-spin" size={20} /> : <Camera size={20} />}
          <span className="hidden sm:inline">{isUploading ? 'Uploading...' : 'Upload Photo'}</span>
          <input type="file" accept="image/*" className="hidden" onChange={handleGeneralUpload} disabled={isUploading} />
        </label>
      </div>

      {loading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="animate-spin text-[#0066A1]" size={48} />
        </div>
      ) : photos.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-3xl border border-[#DADCE0]">
          <Camera size={48} className="mx-auto text-[#DADCE0] mb-4" />
          <h3 className="text-xl font-medium text-[#202124] mb-2">No photos yet</h3>
          <p className="text-[#5F6368]">Be the first to upload a photo or complete a Bingo challenge!</p>
        </div>
      ) : (
        <div className="columns-2 md:columns-3 lg:columns-4 gap-4 space-y-4">
          {photos.map(photo => (
            <div 
              key={photo.id} 
              className="break-inside-avoid relative group rounded-2xl overflow-hidden cursor-pointer bg-black"
              onClick={() => setSelectedPhoto(photo)}
            >
              <img 
                src={photo.thumbnailUrl} 
                alt="Gallery item" 
                className="w-full h-auto object-cover opacity-90 group-hover:opacity-100 transition-opacity"
                loading="lazy"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-4">
                <p className="text-white text-sm font-medium truncate">{photo.ownerName.split('@')[0]}</p>
                {photo.type === 'bingo' && (
                  <span className="inline-block mt-1 px-2 py-0.5 bg-[#34A853] text-white text-[10px] font-bold uppercase rounded-full w-max">
                    Bingo
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <AnimatePresence>
        {selectedPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-4 md:p-8"
            onClick={() => setSelectedPhoto(null)}
          >
            <button 
              className="absolute top-6 right-6 p-3 bg-white/10 hover:bg-white/20 text-white rounded-full transition-colors z-10"
              onClick={() => setSelectedPhoto(null)}
            >
              <X size={24} />
            </button>
            
            <motion.div 
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="relative max-w-5xl w-full max-h-[90vh] flex flex-col md:flex-row bg-[#111] rounded-3xl overflow-hidden shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="flex-1 flex items-center justify-center bg-black min-h-[300px]">
                <img 
                  src={selectedPhoto.url} 
                  alt="Full size" 
                  className="max-w-full max-h-[60vh] md:max-h-[90vh] object-contain"
                />
              </div>
              <div className="w-full md:w-80 bg-white p-6 flex flex-col">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 bg-[#E6F0F6] text-[#0066A1] rounded-full flex items-center justify-center font-bold text-lg">
                    {selectedPhoto.ownerName[0].toUpperCase()}
                  </div>
                  <div>
                    <p className="font-medium text-[#202124]">{selectedPhoto.ownerName}</p>
                    <p className="text-sm text-[#5F6368] flex items-center gap-1">
                      <Clock size={14} />
                      {new Date(selectedPhoto.timestamp).toLocaleString()}
                    </p>
                  </div>
                </div>

                {selectedPhoto.type === 'bingo' && selectedPhoto.bingoChallenge ? (
                  <div className="bg-[#F8F9FA] p-4 rounded-2xl border border-[#DADCE0]">
                    <span className="inline-block px-2.5 py-1 bg-[#E6F4EA] text-[#137333] text-xs font-bold uppercase tracking-wider rounded-full mb-3">
                      Bingo Challenge
                    </span>
                    <p className="text-[#202124] font-medium">{selectedPhoto.bingoChallenge}</p>
                  </div>
                ) : (
                  <div className="bg-[#F8F9FA] p-4 rounded-2xl border border-[#DADCE0]">
                    <span className="inline-block px-2.5 py-1 bg-[#F1F3F4] text-[#5F6368] text-xs font-bold uppercase tracking-wider rounded-full mb-3">
                      General Upload
                    </span>
                    <p className="text-[#5F6368] text-sm">{`Captured at ${siteConfig.eventName}`}</p>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
