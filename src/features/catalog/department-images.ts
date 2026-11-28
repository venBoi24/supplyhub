// Maps department slugs to their cover image paths in /public.
// Add or rename entries when new department images are provided.
export const DEPARTMENT_IMAGES: Record<string, string> = {
  ceramics: "/images/departments/ceramics.jpg.jpg",
  leather: "/images/departments/leather.jpg.jpg",
  textiles: "/images/departments/textiles.jpg.jpg",
  "gaming-consoles": "/images/departments/consoles.jpg.jpg",
  "audio-headphones": "/images/departments/headphones.jpg.jpg",
  "cameras-drones": "/images/departments/camera.jpg.jpg",
  "laptops-computers": "/images/departments/laptops%20&%20computers.jpg.jpg",
  "monitors-displays": "/images/departments/monitors.jpg.jpg",
  networking: "/images/departments/networking.jpg.jpg",
  "pc-parts-components": "/images/departments/pc%20parts.jpg.jpg",
  "printers-office-tech": "/images/departments/printers.jpg.jpg",
  "smart-home-wearables": "/images/departments/smart%20home.jpg.jpg",
  "smartphones-tablets": "/images/departments/smartphones%20&%20tablets.jpg.jpg",
  "tech-accessories": "/images/departments/tech%20accessories.jpg.jpg",
  "tvs-home-entertainment": "/images/departments/tv.jpg.jpg",
};

export function departmentImageFor(slug: string): string | undefined {
  return DEPARTMENT_IMAGES[slug];
}
