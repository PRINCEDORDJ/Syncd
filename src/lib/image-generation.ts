/**
 * Keep image generation opt-in: only direct creation verbs paired with an
 * image-like subject route a Post Generator turn to the image provider.
 */
const IMAGE_GENERATION_REQUEST =
  /\b(?:generate|create|make|draw|illustrate|render|design|add)\b\s+(?:(?:me|us|a|an|the|some|one|another|new|custom|simple|realistic|photorealistic|digital|social|media|post|cover)\s+){0,5}(?:image|picture|photo|artwork|illustration|graphic|visual|logo|banner|cover art|thumbnail|infographic|icon|avatar)\b/i;

export function isExplicitImageGenerationRequest(input: string): boolean {
  return IMAGE_GENERATION_REQUEST.test(input.trim());
}
