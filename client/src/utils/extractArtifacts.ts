/**
 * Extracts artifact and artifactupdate blocks from a message text.
 * Handles multiline content, flexible attribute order, and intelligent merging.
 * When artifactupdate blocks are found, they are merged with existing artifacts.
 */
export function extractAllArtifactsFromMessage(messageText: string, messageId?: string) {
  if (!messageText) {
    console.log('⚠️ [extractArtifacts] No message text provided');
    return [];
  }

  console.log('🔍 [extractArtifacts] Processing message text length:', messageText.length);

  // Regex to match both :::artifact and :::artifactupdate blocks
  const blockRegex = /:::(artifact(?:update)?)\s*\{([^}]*)\}:::\s*([\s\S]*?)\s*:::/g;

  const artifactMap = new Map<string, any>(); // Use Map to track by identifier
  let match;
  let matchCount = 0;

  while ((match = blockRegex.exec(messageText)) !== null) {
    matchCount++;
    const [, type, attrString, content] = match;
    console.log(`📦 [extractArtifacts] Found ${type} block ${matchCount}:`, {
      type,
      attrString: attrString.trim(),
      contentLength: content.length,
    });

    // Parse attributes (key="value" or key='value' pairs) - handle both single and double quotes
    const attrRegex = /(\w+)=(?:"([^"]*)"|'([^']*)'|([^\s}]+))/g;
    const attributes: Record<string, string> = {};
    let attrMatch;
    while ((attrMatch = attrRegex.exec(attrString)) !== null) {
      const key = attrMatch[1];
      const value = attrMatch[2] || attrMatch[3] || attrMatch[4] || '';
      attributes[key] = value;
    }

    console.log('🔧 [extractArtifacts] Parsed attributes:', attributes);

    // Ensure we have required attributes
    if (!attributes.identifier || !attributes.title || !attributes.type) {
      console.log('⚠️ [extractArtifacts] Missing required attributes, using defaults');
      attributes.identifier = attributes.identifier || `artifact-${matchCount}`;
      attributes.title = attributes.title || `Untitled Artifact ${matchCount}`;
      attributes.type = attributes.type || type || 'code';
    }

    const isUpdate = type === 'artifactupdate';
    const identifier = attributes.identifier;

    if (isUpdate) {
      // CRITICAL: During streaming, check if an update artifact for this messageId already exists
      // We need to UPDATE it, not create a new one
      const timestamp = Date.now();
      
      // Find the original artifact (base artifact)
      const originalArtifact = artifactMap.get(identifier);
      
      if (!originalArtifact) {
        console.log(
          '⚠️ [extractArtifacts] artifactupdate found but no original artifact exists, treating as new artifact',
        );

        // Create new artifact from update
        const id = [identifier, 'artifact', attributes.title, messageId || '']
          .join('_')
          .replace(/\s+/g, '_')
          .replace(/[()]/g, '')
          .toLowerCase();

        const newArtifact = {
          id,
          identifier,
          title: attributes.title,
          type: attributes.type,
          content: content.trim(),
          messageId,
          index: matchCount - 1,
          lastUpdateTime: Date.now(),
          isUpdate: false,
          ...attributes,
        };

        artifactMap.set(identifier, newArtifact);
        continue; // Skip to next iteration
      }

      console.log('🔄 [extractArtifacts] Processing artifactupdate for:', identifier);

      // Create unique identifier for the update artifact
      const updatedIdentifier = `${originalArtifact.identifier}_${originalArtifact.type}_${originalArtifact.title}_${messageId}`;

      // CRITICAL: Check if this update already exists (streaming scenario)
      const existingUpdate = artifactMap.get(updatedIdentifier);

      if (existingUpdate) {
        console.log('🔄 [extractArtifacts] Streaming update - REPLACING existing update artifact:', {
          identifier: updatedIdentifier,
          oldContentLength: existingUpdate.content?.length || 0,
          newContentLength: content.trim().length,
          messageId,
        });
        
        // During streaming, merge the new chunk with the ORIGINAL base artifact
        // NOT with the previous update - this ensures we always show base + latest update
        const mergedContent = applyIntelligentMerge(originalArtifact.content, content.trim());
        
        const updatedArtifact = {
          ...existingUpdate,
          content: mergedContent, // MERGE with base, don't just use snippet
          lastUpdateTime: timestamp,
        };

        artifactMap.set(updatedIdentifier, updatedArtifact);
      } else {
        console.log('✨ [extractArtifacts] First update - Creating new update artifact:', {
          identifier: updatedIdentifier,
          contentLength: content.trim().length,
        });

        // First time seeing this update - merge with original
        const mergedContent = applyIntelligentMerge(originalArtifact.content, content.trim());
        const updatedTitle = `${originalArtifact.title}`;

        const updatedId = [updatedIdentifier, 'artifact', updatedTitle, messageId || '']
          .join('_')
          .replace(/\s+/g, '_')
          .replace(/[()]/g, '')
          .toLowerCase();

        const updatedArtifact = {
          id: updatedId,
          identifier: updatedIdentifier,
          title: updatedTitle,
          type: originalArtifact.type,
          content: mergedContent,
          messageId,
          index: originalArtifact.index,
          lastUpdateTime: timestamp,
          isUpdate: true,
          originalIdentifier: identifier,
          parentArtifactId: originalArtifact.id,
          ...attributes,
        };

        artifactMap.set(updatedIdentifier, updatedArtifact);
      }
    } else {
      // This is an original artifact block
      const id = [identifier, 'artifact', attributes.title, messageId || '']
        .join('_')
        .replace(/\s+/g, '_')
        .replace(/[()]/g, '')
        .toLowerCase();

      const artifact = {
        id,
        identifier,
        title: attributes.title,
        type: attributes.type,
        content: content.trim(),
        messageId,
        index: matchCount - 1,
        lastUpdateTime: Date.now(),
        isUpdate: false,
        ...attributes,
      };

      console.log('✅ [extractArtifacts] Created original artifact:', {
        id: artifact.id,
        identifier: artifact.identifier,
        title: artifact.title,
        type: artifact.type,
        contentLength: artifact.content.length,
      });

      artifactMap.set(identifier, artifact);
      
      // CRITICAL DEBUG: Log if we're replacing an existing artifact (streaming scenario)
      const wasReplaced = artifactMap.has(identifier);
      if (wasReplaced) {
        console.log('🔄 [extractArtifacts] REPLACED existing artifact during streaming:', {
          identifier,
          previousContentLength: artifactMap.get(identifier)?.content?.length || 0,
          newContentLength: content.length,
          EXPECTED: 'New content should be LONGER (progressive streaming)',
        });
      }
    }
  }

  const artifacts = Array.from(artifactMap.values());
  console.log(`🎯 [extractArtifacts] Total artifacts extracted: ${artifacts.length}`);
  
  // CRITICAL: Log each artifact's content preview to detect duplication
  artifacts.forEach((art, idx) => {
    const contentLines = art.content?.split('\n') || [];
    const hasDuplication = contentLines.filter((line, i, arr) => 
      arr.filter(l => l === line).length > 3
    ).length > 0;
    
    console.log(`📄 [extractArtifacts] Artifact ${idx}:`, {
      id: art.id,
      identifier: art.identifier,
      contentLength: art.content?.length || 0,
      contentLines: contentLines.length,
      hasDuplication,
      contentPreview: art.content?.substring(0, 500),
    });
  });
  
  return artifacts;
}

/**
 * Apply intelligent merging of update content with original content
 */
// function applyIntelligentMerge(originalContent: string, updateContent: string): string {
//   console.log('🔀 [extractArtifacts] Applying intelligent merge');

//   // Simple strategy: if update content is significantly smaller, it might be a focused change
//   const originalLines = originalContent.split('\n');
//   const updateLines = updateContent.split('\n');

//   // If update is much smaller than original, try to find best insertion point
//   if (updateLines.length < originalLines.length * 0.8) {
//     console.log('📝 [extractArtifacts] Small update detected, using smart insertion');

//     // Find the best match point by looking for similar content
//     let bestMatch = -1;
//     let bestScore = 0;

//     for (let i = 0; i <= originalLines.length - updateLines.length; i++) {
//       let score = 0;
//       for (let j = 0; j < Math.min(3, updateLines.length); j++) {
//         if (i + j < originalLines.length) {
//           const similarity = calculateSimilarity(
//             originalLines[i + j].trim(),
//             updateLines[j].trim(),
//           );
//           score += similarity;
//         }
//       }
//       if (score > bestScore) {
//         bestScore = score;
//         bestMatch = i;
//       }
//     }

//     // If we found a good match (similarity > 0.6), replace that section
//     if (bestMatch >= 0 && bestScore > 0.6) {
//       const before = originalLines.slice(0, bestMatch);
//       const after = originalLines.slice(bestMatch + updateLines.length);
//       const merged = [...before, ...updateLines, ...after].join('\n');

//       console.log(
//         '🧠 [extractArtifacts] Smart merge applied at line',
//         bestMatch,
//         'with score',
//         bestScore,
//       );
//       return merged;
//     }
//   }

//   // Fallback: append the update content
//   console.log('📄 [extractArtifacts] Using append strategy');
//   return originalContent + '\n\n' + updateContent;
// }

// /**
//  * Calculate similarity between two strings (0-1 score)
//  */
// function calculateSimilarity(str1: string, str2: string): number {
//   if (str1 === str2) return 1;
//   if (str1.length === 0 || str2.length === 0) return 0;

//   const longer = str1.length > str2.length ? str1 : str2;
//   const shorter = str1.length > str2.length ? str2 : str1;

//   if (longer.length === 0) return 1;

//   // Simple character-based similarity
//   const editDistance = calculateEditDistance(longer, shorter);
//   return (longer.length - editDistance) / longer.length;
// }

// /**
//  * Calculate edit distance between two strings using dynamic programming
//  */
// function calculateEditDistance(str1: string, str2: string): number {
//   const matrix = Array(str2.length + 1)
//     .fill(null)
//     .map(() => Array(str1.length + 1).fill(null));

//   for (let i = 0; i <= str1.length; i++) matrix[0][i] = i;
//   for (let j = 0; j <= str2.length; j++) matrix[j][0] = j;

//   for (let j = 1; j <= str2.length; j++) {
//     for (let i = 1; i <= str1.length; i++) {
//       const indicator = str1[i - 1] === str2[j - 1] ? 0 : 1;
//       matrix[j][i] = Math.min(
//         matrix[j][i - 1] + 1, // deletion
//         matrix[j - 1][i] + 1, // insertion
//         matrix[j - 1][i - 1] + indicator, // substitution
//       );
//     }
//   }

//   return matrix[str2.length][str1.length];
// }

/**
 * Apply intelligent merging of update content with original content
 */
function applyIntelligentMerge(originalContent: string, updateContent: string): string {
  console.log('🔀 [extractArtifacts] Applying intelligent merge');
  
  // Parse the update content to find what's being changed
  const updateLines = updateContent.split('\n');
  const originalLines = originalContent.split('\n');
  
  // Strategy: Replace matching sections in the original with the update
  // Find where the update content appears in the original
  let bestMatchIndex = -1;
  let bestMatchScore = 0;
  
  // Look for the first few lines of update in the original
  const searchLines = updateLines.slice(0, Math.min(3, updateLines.length));
  
  for (let i = 0; i <= originalLines.length - searchLines.length; i++) {
    let score = 0;
    for (let j = 0; j < searchLines.length; j++) {
      const origLine = originalLines[i + j]?.trim() || '';
      const updateLine = searchLines[j]?.trim() || '';
      
      // Check if lines match (either exactly or partially)
      if (origLine === updateLine) {
        score += 2; // Exact match
      } else if (origLine.includes(updateLine) || updateLine.includes(origLine)) {
        score += 1; // Partial match
      }
    }
    
    if (score > bestMatchScore) {
      bestMatchScore = score;
      bestMatchIndex = i;
    }
  }
  
  // If we found a good match location (score >= 2), replace that section
  if (bestMatchIndex >= 0 && bestMatchScore >= 2) {
    const before = originalLines.slice(0, bestMatchIndex);
    const after = originalLines.slice(bestMatchIndex + updateLines.length);
    const merged = [...before, ...updateLines, ...after].join('\n');
    
    console.log('✅ [extractArtifacts] Smart merge - replaced section at line', bestMatchIndex);
    return merged;
  }
  
  // Fallback: If no good match, REPLACE the entire content with the update
  // During streaming, each chunk should REPLACE the previous, not append
  console.log('⚠️ [extractArtifacts] No match found - REPLACING original with update');
  return updateContent;
}

