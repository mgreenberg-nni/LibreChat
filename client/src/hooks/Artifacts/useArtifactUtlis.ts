import { artifactCache } from '~/components/Artifacts/ArtifactCache';

// --- Post-merge sanitizer: fixes common merge artifacts like malformed attributes ---
function _sanitizeMergeResult(content: string): string {
  if (!content) return content;

  let fixed = content;

  const malformedClassNamePattern = /(className\s*=\s*"[^"]*")>"[^"]*">/g;
  if (malformedClassNamePattern.test(fixed)) {
    console.warn('🧹 [SANITIZE] Detected malformed className - fixing...');
    fixed = fixed.replace(malformedClassNamePattern, (_match, capture) => {
      console.log('  Fixed:', _match, '→', capture + '>');
      return capture + '>';
    });
  }

  // CRITICAL FIX: Detect and fix malformed style attributes
  // Pattern: style="value1">"value2">
  const malformedStylePattern = /(style\s*=\s*"[^"]*")>"[^"]*">/g;
  if (malformedStylePattern.test(fixed)) {
    console.warn('🧹 [SANITIZE] Detected malformed style - fixing...');
    fixed = fixed.replace(malformedStylePattern, (_match, capture) => {
      console.log('  Fixed:', _match, '→', capture + '>');
      return capture + '>';
    });
  }

  // CRITICAL FIX: Detect and fix malformed id/data attributes
  // Pattern: id="value1">"value2"> or data-*="value1">"value2">
  const malformedIdPattern = /((id|data-[a-z-]+)\s*=\s*"[^"]*")>"[^"]*">/g;
  if (malformedIdPattern.test(fixed)) {
    console.warn('🧹 [SANITIZE] Detected malformed id/data attribute - fixing...');
    fixed = fixed.replace(malformedIdPattern, (_match, capture) => {
      console.log('  Fixed:', _match, '→', capture + '>');
      return capture + '>';
    });
  }

  return fixed;
}

// --- Sanitizer: removes duplicate closing tags, orphan style fragments, dangling tails, duplicated <p> blocks, and DUPLICATE DOCTYPE/HTML ---
function _sanitizeArtifactContent(html: string): string {
  if (!html) return html;
  let out = html;

  // CRITICAL: Remove ALL duplicate DOCTYPE declarations (keep only the first one)
  const doctypeMatches = out.match(/<!DOCTYPE[^>]*>/gi);
  if (doctypeMatches && doctypeMatches.length > 1) {
    console.log('🧹 [sanitize] Found duplicate DOCTYPE declarations:', doctypeMatches.length);
    // Keep only the first DOCTYPE, remove all others
    const firstDoctype = doctypeMatches[0];
    out = out.replace(/<!DOCTYPE[^>]*>/gi, ''); // Remove all
    out = firstDoctype + out; // Add first one back at the start
  }

  // CRITICAL: Remove duplicate <html> opening tags (keep only the first one)
  const htmlOpenMatches = out.match(/<html[^>]*>/gi);
  if (htmlOpenMatches && htmlOpenMatches.length > 1) {
    console.log('🧹 [sanitize] Found duplicate <html> opening tags:', htmlOpenMatches.length);
    let foundFirst = false;
    out = out.replace(/<html[^>]*>/gi, (match) => {
      if (!foundFirst) {
        foundFirst = true;
        return match; // Keep first
      }
      return ''; // Remove duplicates
    });
  }

  // Deduplicate closing tags
  out = out.replace(/<\/body>\s*<\/body>/gi, '</body>').replace(/<\/html>\s*<\/html>/gi, '</html>');

  // CRITICAL: If there are multiple </html> tags, keep only the LAST one
  const htmlCloseMatches = out.match(/<\/html>/gi);
  if (htmlCloseMatches && htmlCloseMatches.length > 1) {
    console.log('🧹 [sanitize] Found duplicate </html> closing tags:', htmlCloseMatches.length);
    // Remove all but the last one
    let count = 0;
    const totalMatches = htmlCloseMatches.length;
    out = out.replace(/<\/html>/gi, () => {
      count++;
      if (count < totalMatches) {
        return ''; // Remove all except last
      }
      return '</html>'; // Keep last one
    });
  }

  // Remove orphan attribute/style fragment lines (e.g., "yle=\"...")
  out = out
    .split('\n')
    .filter((l) => !/^\s*:?(y?le)="[^"]*$/.test(l.trim()))
    .filter((l) => !/^(y?le)="[^"]*/.test(l.trim()))
    .join('\n');

  // Cut off anything after final </html>
  const htmlCloseIdx = out.toLowerCase().lastIndexOf('</html>');
  if (htmlCloseIdx !== -1) {
    out = out.slice(0, htmlCloseIdx + 7);
  }

  // Deduplicate identical <p> lines inside body
  out = out.replace(/(<body[^>]*>)([\s\S]*?)(<\/body>)/i, (_, open, inner, close) => {
    const seen = new Set<string>();
    const cleaned = inner
      .split('\n')
      .filter((line) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('<p')) return true;
        if (seen.has(trimmed)) return false;
        seen.add(trimmed);
        return true;
      })
      .join('\n');
    return open + cleaned + close;
  });

  return out;
}

export async function ensureArtifactCacheHydrated(
  artifactId: string,
  artifactCacheInst = artifactCache,
) {
  console.log('load db for artifact', artifactId);
  await artifactCacheInst.initWithDatabase(artifactId);
  await artifactCacheInst._loadFromDatabase(artifactId);
}

export function applyPartialUpdate(
  originalContent: string,
  updateContent: string,
  artifactId: string,
  count: number,
  artifacts?: Record<string, any>,
  skipValidation?: boolean, // NEW: Skip validation when applying sequential updates
): string {
  // --- NEW HELPERS (dedupe & body replacement) ---
  const isFullDoc = (c: string) => /<!DOCTYPE|<html|<head>|<body>/i.test(c);
  const isSnippet = (c: string) => !isFullDoc(c) && /<p[ >]/i.test(c);

  /**
   * Normalize text for comparison - handles quote escaping and style differences
   * This helps match originalText from LLM against actual code when there are escaping differences
   * CRITICAL: Treats \" and " as identical (same for \' and ')
   */
  const normalizeForComparison = (text: string): string => {
    let normalized = text;

    // 1. CRITICAL: Unescape quotes - convert \" to " and \' to '
    // This makes className=\"text\" match className="text" in the actual code
    normalized = normalized.replace(/\\"/g, '"'); // \" → "
    normalized = normalized.replace(/\\'/g, "'"); // \' → '
    normalized = normalized.replace(/\\\\/g, '\\'); // \\\\ → \\

    normalized = normalized.replace(/\\n/g, '\n');

    if (
      normalized.startsWith('"') &&
      normalized.endsWith('"') &&
      normalized.length > 2 &&
      !normalized.slice(1, -1).includes('"') // No quotes in the middle (simple quoted string)
    ) {
      console.log('🔧 [NORMALIZATION] Removing outer wrapper quotes from simple quoted string');
      normalized = normalized.slice(1, -1); // Remove first and last quote
    }

    // 3. CRITICAL: Remove malformed wrapping quotes from template literals
    // LLM sometimes wraps template literals like: "${...}`}" or "\`...\`"
    // We need to unwrap these to match the actual code structure
    if (normalized.startsWith('"') && (normalized.includes('${') || normalized.includes('`'))) {
      // Check for patterns like: "${...}" or "`...`" or "${...`}"
      if (normalized.match(/^"[\$`].*[`}]"$/)) {
        console.log('🔧 [NORMALIZATION] Removing malformed template literal wrapping quotes');
        normalized = normalized.slice(1, -1); // Remove first and last quote
      }
    }

    // 4. CRITICAL: Fix malformed template literal endings
    // LLM sometimes provides: "...}\nhover transition\n`}"
    // Should be: "...} hover:opacity-80 transition `"
    // Pattern: ends with \n`}" or \n`} or similar malformed closings
    if (normalized.match(/\\n[`}]+["']?$/)) {
      console.log('🔧 [NORMALIZATION] Detected malformed template literal ending');
      // This is too corrupted - we can't reliably fix it
      // Instead, we'll try to extract just the core content
    }

    // 5. Normalize whitespace patterns (spaces vs tabs)
    normalized = normalized.replace(/\t/g, '  '); // Convert tabs to 2 spaces

    // 6. Normalize line endings (CRLF vs LF)
    normalized = normalized.replace(/\r\n/g, '\n');

    // 7. CRITICAL: Trim trailing whitespace on each line (but preserve leading indentation structure)
    // This helps match template literals where LLM might include/exclude trailing spaces
    normalized = normalized
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n');

    return normalized;
  };

  // CRITICAL: Extract base identifier EARLY so it's available for snippet logic
  artifactId = artifactId.toLowerCase();
  const baseIdentifier = artifactId.split('_update')[0];
  const isUpdateArtifact = artifactId.includes('_update');

  if (originalContent === updateContent) {
    console.log('No changes detected, skipping update.', artifactId);
    return originalContent;
  }

  // SPECIAL CASE: Original is full doc, incoming is a snippet
  // Check if we have selection context - if yes, use it for precise placement
  // If no, STRICT MODE: return original (don't append without selection!)
  if (isFullDoc(originalContent) && isSnippet(updateContent)) {
    //console.log('🩹 [Snippet Update] Detected snippet update to full document');

    // STRATEGY: Try to find selection context first for precise placement
    const selectionContext =
      artifactCache.getSelection(artifactId) || artifactCache.getSelection(baseIdentifier);

    if (
      selectionContext &&
      typeof selectionContext.startLine === 'number' &&
      typeof selectionContext.endLine === 'number' &&
      typeof selectionContext.startColumn === 'number' &&
      typeof selectionContext.endColumn === 'number'
    ) {
      console.log('✅ [Snippet Update] Found selection context - using precise placement:', {
        startLine: selectionContext.startLine,
        endLine: selectionContext.endLine,
        startColumn: selectionContext.startColumn,
        endColumn: selectionContext.endColumn,
      });

      // Use the precise line/column placement logic below
      // DON'T return here - let it fall through to the line-based merging
    } else {
      return originalContent; // STRICT MODE: Don't append without selection!
    }
  }

  // CRITICAL: Trim leading/trailing whitespace from updateContent
  // This prevents unwanted spaces when merging snippets into the artifact
  const trimmedUpdateContent = updateContent.trim();

  console.log('🔧 [applyPartialUpdate] Starting update:', {
    artifactId,
    originalContentLength: originalContent.length,
    updateContentLength: updateContent.length,
    updateContentLengthAfterTrim: trimmedUpdateContent.length,
    originalPreview: originalContent.substring(0, 100),
    updatePreview: updateContent.substring(0, 100),
    updatePreviewTrimmed: trimmedUpdateContent.substring(0, 100),
    trimmedChars: updateContent.length - trimmedUpdateContent.length,
  });

  // Use trimmed content for the rest of the function
  updateContent = trimmedUpdateContent;

  artifactId = artifactId.toLowerCase();

  if (artifactCache._selectionCache.size === 0) {
    // console.warn(
    //   '⚠️ [applyPartialUpdate] Selection cache is EMPTY! This should not happen after cache load.',
    // );
    // console.warn('⚠️ [applyPartialUpdate] Possible causes:');
    // console.warn('   1. Database query returned 0 results (wrong conversationId?)');
    // console.warn('   2. loadConversationCache was called but found no entries');
    // console.warn('   3. Cache was cleared after loading');
    // console.warn(
    //   '⚠️ [applyPartialUpdate] Attempting to load from database for this specific artifact...',
    // );

    // Try to load from database as a fallback (this is sync in the sense that we log it, but won't block)
    artifactCache._loadFromDatabase(artifactId).then(() => {
      console.log(
        '📥 [applyPartialUpdate] Emergency database load completed, cache size now:',
        artifactCache._selectionCache.size,
      );
    });
  }

  const allSelectionValues = Array.from(artifactCache._selectionCache.values());
  const allSelectionEntries = Array.from(artifactCache._selectionCache.entries());

  // Strategy 1: Try cached selection context for this artifact first
  let cachedSelection = artifactCache.getSelection(artifactId);
  console.log('artifactCache for selection', cachedSelection);
  const cachedSelectiontest = artifactCache._loadFromDatabase(artifactId);
  console.log('📍 [applyPartialUpdate] Strategy 1 result (exact ID match):', {
    artifactId,
    found: !!cachedSelection,
    selection: cachedSelection,
    selectionTest: cachedSelectiontest,
    CRITICAL_CHECK: {
      lookingFor: artifactId,
      availableKeys: Array.from(artifactCache._selectionCache.keys()),
      exactMatch: artifactCache._selectionCache.has(artifactId),
    },
  });

  // Strategy 1.5: If this is an update artifact and no selection found, try the base identifier
  if (!cachedSelection && isUpdateArtifact && baseIdentifier) {
    cachedSelection = artifactCache.getSelection(baseIdentifier);
    console.log('📍 [applyPartialUpdate] Strategy 1.5 result (base identifier):', {
      baseIdentifier,
      found: !!cachedSelection,
      selection: cachedSelection,
    });
  }

  // Strategy 1.75: Search by identifier substring match (most flexible)
  // This handles cases where the selection key has a timestamp or other suffix
  if (!cachedSelection && (baseIdentifier || artifactId)) {
    const updateIndexMatch = artifactId.match(/_update(\d+)_/);
    const updateIndex = updateIndexMatch ? parseInt(updateIndexMatch[1], 10) : null;
    // Fuzzy matching can cause update0's selection to be used for update1
    const exactMatch = allSelectionEntries.find(([key, _val]) => {
      return key.toLowerCase() === artifactId.toLowerCase();
    });

    if (exactMatch) {
      cachedSelection = exactMatch[1];
    } else if (updateIndex !== null) {
      // Strategy 1.6: If exact match failed but this is an update artifact,
      // try searching for selections with the same base identifier but different update indices
      // This handles the case where the update index was calculated differently
      console.warn('⚠️ [applyPartialUpdate] No exact match - trying adjacent update indices', {
        requestedArtifactId: artifactId,
        requestedUpdateIndex: updateIndex,
        allAvailableKeys: allSelectionEntries.map(([key]) => key),
      });

      // Try update indices from 0 to 10 (should cover most cases)
      for (let tryIndex = 0; tryIndex <= 10; tryIndex++) {
        if (tryIndex === updateIndex) continue; // Already tried exact match

        const tryArtifactId = artifactId.replace(/_update\d+_/, `_update${tryIndex}_`);
        console.log(`   🔍 Trying index ${tryIndex}: ${tryArtifactId}`);

        const tryMatch = allSelectionEntries.find(
          ([key, _val]) => key.toLowerCase() === tryArtifactId.toLowerCase(),
        );

        if (tryMatch) {
          cachedSelection = tryMatch[1];
          console.warn('⚠️✅ [applyPartialUpdate] FOUND selection with DIFFERENT update index!', {
            requestedArtifactId: artifactId,
            requestedUpdateIndex: updateIndex,
            foundArtifactId: tryMatch[0],
            foundUpdateIndex: tryIndex,
            WARNING: 'Update index mismatch - this indicates a race condition in update counting',
            selectionDetails: {
              startLine: cachedSelection.startLine,
              endLine: cachedSelection.endLine,
              startColumn: cachedSelection.startColumn,
              endColumn: cachedSelection.endColumn,
            },
          });
          break;
        }
      }

      // Strategy 1.7: If still not found, try FUZZY matching - match any selection with same base identifier
      if (!cachedSelection) {
        console.warn(
          '⚠️ [Strategy 1.7] Index fallback failed - trying FUZZY base identifier match',
        );

        const baseId = artifactId.split('_update')[0]; // e.g., "tiny-html"
        const fuzzyMatch = allSelectionEntries.find(([key, _val]) => {
          const keyBase = key.split('_update')[0];
          return keyBase.toLowerCase() === baseId.toLowerCase();
        });

        if (fuzzyMatch) {
          cachedSelection = fuzzyMatch[1];
          console.warn('⚠️✅ [Strategy 1.7] FOUND selection via FUZZY base match!', {
            requestedArtifactId: artifactId,
            foundArtifactId: fuzzyMatch[0],
            WARNING:
              'Using fuzzy match - this may apply to wrong location if multiple updates exist',
          });
        }
      }
    }
  }

  // Strategy 2: Search allSelectionEntries for any match
  if (!cachedSelection && allSelectionEntries.length > 0) {
    const selectionEntryValue = allSelectionEntries.find(
      ([key]) => key.replace(/\s+/g, '_').toLowerCase() === artifactId,
    );

    if (selectionEntryValue) {
      cachedSelection = selectionEntryValue[1];
      console.log('✅ Found cachedSelection from allSelectionEntries:', {
        cacheKey: selectionEntryValue[0],
        artifactId: cachedSelection.artifactId,
        fileKey: cachedSelection.fileKey,
        startLine: cachedSelection.startLine,
        endLine: cachedSelection.endLine,
        hasOriginalText: !!cachedSelection.originalText,
        originalTextPreview: cachedSelection.originalText?.substring(0, 50),
      });
    }
  }

  // Strategy 3: Search all selection values
  if (!cachedSelection && allSelectionValues) {
    console.log('strategy 3');

    console.log('updateContent.trim().replace', updateContent.trim().replace(/\n+$/, ''));
    console.log('No cached selection found, searching allSelectionValues...', allSelectionValues);
    // Try to find a selection context in allSelectionValues for this artifactId
    cachedSelection = allSelectionValues.find((cache) => cache.artifactId === artifactId);
  }

  // Strategy 4: Try previous artifact as fallback
  // For chained updates, each update MUST have its own selection context
  if (!cachedSelection && artifacts && !isUpdateArtifact) {
    console.log(
      '🔍 [applyPartialUpdate] Strategy 4: Looking for previous artifact selection (NON-UPDATE artifacts only)',
    );

    const artifactArray = Object.values(artifacts);

    // Sort artifacts by time (oldest to newest) to find the one that came just before this one
    const sortedArtifacts = artifactArray
      .filter((a) => a.id !== artifactId) // Exclude current artifact
      .sort((a, b) => a.lastUpdateTime - b.lastUpdateTime); // Oldest first

    // Find the artifact that came just before the current one
    const currentArtifact = artifactArray.find((a) => a.id === artifactId);
    const currentTime = currentArtifact?.lastUpdateTime || 0;

    // Get all artifacts BEFORE this one (earlier timestamp)
    const previousArtifacts = sortedArtifacts
      .filter((a) => a.lastUpdateTime < currentTime)
      .sort((a, b) => b.lastUpdateTime - a.lastUpdateTime); // Most recent first

    const previousArtifact = previousArtifacts[0]; // The most recent one before current

    if (previousArtifact) {
      const previousArtifactId = previousArtifact.id;
      // Try to get selection from the previous artifact's ID
      cachedSelection = artifactCache.getSelection(previousArtifactId);

      console.log('📍 [Strategy 4] Selection lookup result:', {
        previousArtifactId,
        found: !!cachedSelection,
        selection: cachedSelection,
        startLine: cachedSelection?.startLine,
        endLine: cachedSelection?.endLine,
        originalTextPreview: cachedSelection?.originalText?.substring(0, 50),
      });
    } else {
      console.log('⚠️ [Strategy 4] No previous artifact found');
    }
  } else if (!cachedSelection && isUpdateArtifact) {
    console.warn(
      '⚠️ [applyPartialUpdate] Skipping Strategy 4 for UPDATE artifact - chained updates must have their own selection context',
    );
  }

  // If no valid selection context, treat as FULL REPLACEMENT for update artifacts
  // This is safe for chained updates where we don't have line/column info
  if (
    !cachedSelection ||
    typeof cachedSelection.startLine !== 'number' ||
    typeof cachedSelection.endLine !== 'number' ||
    typeof cachedSelection.startColumn !== 'number' ||
    typeof cachedSelection.endColumn !== 'number'
  ) {
    return originalContent; // Keep base unchanged - snippet is in update artifact
  }

  // --- Precise merging using line and column ---
  let startLine = cachedSelection.startLine;
  let endLine = cachedSelection.endLine;
  let startColumn = cachedSelection.startColumn;
  let endColumn = cachedSelection.endColumn;
  const lines = originalContent.split('\n');
  if (typeof updateContent === 'undefined') return originalContent;
  const updateLines = updateContent.split('\n');

  console.log('📍 [MERGE LOCATION] Starting precise merge:', {
    startLine,
    endLine,
    startColumn,
    endColumn,
    totalLinesInOriginal: lines.length,
    linesBeingReplaced: endLine - startLine + 1,
  });

  // Before applying update, check if updateContent already exists in originalContent
  // This prevents double text from appearing when coordinates are wrong
  if (updateContent && originalContent) {
    // Check if the exact update content already exists in the artifact
    const updateAlreadyExists = originalContent.includes(updateContent);

    if (updateAlreadyExists && cachedSelection?.originalText) {
      // Also check if the originalText exists - if both exist, this is likely a duplicate application
      const originalTextExists = originalContent.includes(cachedSelection.originalText);

      if (originalTextExists) {
        console.warn('⚠️ [DUPLICATION DETECTED] Update content already exists in artifact!', {
          updateContentLength: updateContent.length,
          updateContentPreview: updateContent.substring(0, 100),
          originalTextExists,
          decision: 'Attempting smart replacement instead of duplication',
        });

        // Try to replace originalText with updateContent (if they're different)
        if (cachedSelection.originalText !== updateContent) {
          const updatedContent = originalContent.replace(
            cachedSelection.originalText,
            updateContent,
          );

          if (updatedContent !== originalContent) {
            console.log(
              '✅ [DUPLICATION AVOIDED] Successfully replaced originalText with updateContent',
            );
            return updatedContent;
          }
        }

        // If originalText and updateContent are the same, no change needed
        console.log(
          '⏭️ [DUPLICATION AVOIDED] originalText and updateContent are identical - returning unchanged',
        );
        return originalContent;
      }
    }
  }

  // This prevents updates from being applied to the wrong location
  // Even in sequential mode, we MUST validate originalText exists and find its correct location
  // EXCEPTION: If selection source is 'user' (manual UI selection), ALWAYS trust coordinates!
  if (cachedSelection?.originalText) {
    // 🎯 CRITICAL: Check if this is a MANUAL USER SELECTION
    // User selections from the UI are ALWAYS accurate and current - never validate them!
    if (cachedSelection.source === 'user') {
      console.log('✅ [USER SELECTION] Skipping validation - user selections are always accurate', {
        source: cachedSelection.source,
        startLine: cachedSelection.startLine,
        endLine: cachedSelection.endLine,
        startColumn: cachedSelection.startColumn,
        endColumn: cachedSelection.endColumn,
        reason: 'Manual user selections from UI are current and trustworthy',
        WILL_USE_EXACT_COORDINATES: true,
      });
      // Skip all validation - jump straight to merge with provided coordinates
    } else {
      console.log('🔍 [VALIDATION] Checking if originalText matches current content...', {
        skipValidation,
        source: cachedSelection.source || 'llm (default)',
        mode: skipValidation
          ? 'SEQUENTIAL (will search for originalText but skip exact match check)'
          : 'FULL VALIDATION',
        reason: 'LLM-provided coordinates may be stale after previous updates',
      });
    }

    // CRITICAL: Only validate LLM selections - user selections are always trusted
    if (cachedSelection.source !== 'user') {
      // CRITICAL: Check if originalText is too generic or empty
      let originalText = cachedSelection.originalText;

      // 🔧 CRITICAL FIX: Apply normalizeForComparison() to handle ALL escaping issues
      // This includes: \", \', \\, string concatenation, and whitespace normalization
      // MUST be done BEFORE any matching operations
      const hasEscapedNewlines = originalText.indexOf('\\n') !== -1;
      const hasEscapedQuotes =
        originalText.indexOf('\\"') !== -1 || originalText.indexOf("\\'") !== -1;
      const hasStringConcat = originalText.includes("' + '");

      if (hasEscapedNewlines || hasEscapedQuotes || hasStringConcat) {
        console.warn('⚠️ [PARSING] originalText contains escaped characters - normalizing...', {
          rawOriginalText: originalText.substring(0, 200),
          hasEscapedNewlines,
          hasEscapedQuotes,
          hasStringConcat,
        });

        // Remove string concatenation: ' + '
        let parsedText = originalText.replace(/'\s*\+\s*'/g, '');

        // Remove quotes at start/end if present (e.g., "text" -> text)
        parsedText = parsedText.replace(/^["']|["']$/g, '');

        // Unescape special characters (including newlines)
        parsedText = parsedText.replace(/\\n/g, '\n'); // \n -> actual newline

        // NOW apply normalizeForComparison to handle quotes and other escaping
        parsedText = normalizeForComparison(parsedText);

        console.log('✅ [PARSING] Normalized text with normalizeForComparison():', {
          before: originalText.substring(0, 100),
          after: parsedText.substring(0, 100),
          beforeLength: originalText.length,
          afterLength: parsedText.length,
        });

        originalText = parsedText;

        // Update the cached selection with normalized text for future searches
        cachedSelection = {
          ...cachedSelection,
          originalText: parsedText,
        };
      } else {
        // CRITICAL: Even if no escaped newlines/quotes detected, STILL normalize
        // This catches cases where the detection fails but escaping is present
        const normalizedText = normalizeForComparison(originalText);
        if (normalizedText !== originalText) {
          console.warn('⚠️ [NORMALIZATION] Applied normalizeForComparison() without detection:', {
            before: originalText.substring(0, 100),
            after: normalizedText.substring(0, 100),
          });
          originalText = normalizedText;
          cachedSelection = {
            ...cachedSelection,
            originalText: normalizedText,
          };
        }
      }

      // ENHANCED: More comprehensive generic text detection
      const _commonGenericPatterns = [
        '',
        '</div>',
        '<div>',
        '</body>',
        '<body>',
        '</html>',
        '<html>',
        '</span>',
        '<span>',
        '</p>',
        '<p>',
        'return (',
        '}',
        '{',
        ')',
        '(',
        ';',
        'className=',
        'style=',
      ];

      // const isExactGeneric = commonGenericPatterns.some((pattern) => originalText === pattern);
      // const isOnlyWhitespace = /^[\s\n]*$/.test(originalText);
      // const isTooShort = originalText.trim().length < 10; // Increased from 5 to 10
      // const isOnlyClosingTag = /^<\/\w+>$/.test(originalText.trim()); // Only a closing tag
      // const isOnlyOpeningTag = /^<\w+>$/.test(originalText.trim()); // Only an opening tag without attributes

      // const isGenericText =
      //   isExactGeneric || isOnlyWhitespace || isTooShort || isOnlyClosingTag || isOnlyOpeningTag;

      // if (isGenericText) {
      //   console.error('❌ [VALIDATION FAILED] originalText is too generic or empty!', {
      //     originalText: originalText,
      //     originalTextLength: originalText.length,
      //     trimmedLength: originalText.trim().length,
      //     reason: 'originalText must be descriptive enough to uniquely identify location',
      //     requiredMinLength: 10,
      //     isExactGeneric,
      //     isOnlyWhitespace,
      //     isTooShort,
      //     isOnlyClosingTag,
      //     isOnlyOpeningTag,
      //     CRITICAL: 'Refusing to apply update - too risky without specific context',
      //     suggestion:
      //       'Include more context: full line with attributes, indentation, or surrounding code',
      //   });
      //   // REFUSE to apply update - return original content unchanged
      //   return originalContent;
      // }

      // CRITICAL: Check if originalText appears multiple times in the artifact
      const allOccurrences = originalContent.split(originalText).length - 1;
      if (allOccurrences > 1) {
        console.error('❌ [VALIDATION FAILED] originalText appears multiple times in artifact!', {
          originalText: originalText.substring(0, 100),
          occurrenceCount: allOccurrences,
          reason: 'originalText is not unique - could match wrong location',
          CRITICAL: 'Refusing to apply update - ambiguous location',
          suggestion: 'originalText should include more context to be unique',
          locationsFound: originalContent
            .split('\n')
            .map((line, idx) => ({ line: idx, contains: line.includes(originalText) }))
            .filter((item) => item.contains)
            .map((item) => `Line ${item.line}`),
        });

        // ATTEMPT TO DISAMBIGUATE: Try to find which occurrence matches based on coordinates
        // CRITICAL FIX: Use EXPANDED ±50 line range + column coordinates for disambiguation
        console.warn(
          '🔍 [DISAMBIGUATION] Attempting to find correct occurrence using EXPANDED coordinates...',
        );

        const allLines = originalContent.split('\n');
        const lineLocations = allLines
          .map((lineContent, idx) => ({
            line: idx,
            contains: lineContent.includes(originalText),
            lineContent: lineContent,
            columnIndex: lineContent.indexOf(originalText),
          }))
          .filter((item) => item.contains);

        console.log('📍 [DISAMBIGUATION] All occurrences found:', {
          totalOccurrences: lineLocations.length,
          occurrencesWithLineNumbers: lineLocations.map((loc) => ({
            lineNumber: loc.line,
            columnStart: loc.columnIndex,
            linePreview: loc.lineContent.substring(0, 80),
          })),
        });

        console.log('📍 [DISAMBIGUATION] Checking line', startLine, '±50 lines (EXPANDED):', {
          targetLine: startLine,
          targetColumn: startColumn,
          searchRange: `${Math.max(0, startLine - 50)} to ${Math.min(allLines.length - 1, startLine + 50)}`,
          providedCoordinates: {
            startLine,
            endLine,
            startColumn,
            endColumn,
          },
        });

        // 🧠 ELEMENT-AWARE DISAMBIGUATION HELPER
        // Extract element type and context from a line
        const extractElementContext = (lineContent: string, lineIndex: number) => {
          // Extract element tag name (e.g., <button>, <input>, <div>)
          const elementMatch = lineContent.match(/<(\w+)[\s>]/);
          const elementType = elementMatch ? elementMatch[1].toLowerCase() : null;

          // Extract unique attributes (id, onClick, type, name, etc.)
          const idMatch = lineContent.match(/\bid=["']([^"']+)["']/);
          const onClickMatch = lineContent.match(/\bonClick=/);
          const typeMatch = lineContent.match(/\btype=["']([^"']+)["']/);
          const nameMatch = lineContent.match(/\bname=["']([^"']+)["']/);
          const dataMatch = lineContent.match(/\bdata-[\w-]+=["']([^"']+)["']/);

          // Calculate context score - how unique/specific is this line?
          let contextScore = 0;
          if (idMatch) contextScore += 10; // IDs are very unique
          if (onClickMatch) contextScore += 5; // Event handlers are fairly unique
          if (typeMatch) contextScore += 3;
          if (nameMatch) contextScore += 3;
          if (dataMatch) contextScore += 2;
          if (elementType) contextScore += 1;

          return {
            lineIndex,
            elementType,
            hasId: !!idMatch,
            hasOnClick: !!onClickMatch,
            hasType: !!typeMatch,
            hasName: !!nameMatch,
            hasDataAttr: !!dataMatch,
            contextScore,
            lineContent,
          };
        };

        // Extract context for each occurrence
        const locationsWithContext = lineLocations.map((loc) => ({
          ...loc,
          context: extractElementContext(allLines[loc.line], loc.line),
        }));

        // Extract context for the TARGET line (what LLM specified)
        const targetLineContext =
          startLine < allLines.length
            ? extractElementContext(allLines[startLine], startLine)
            : null;

        console.log('🧠 [ELEMENT-AWARE DISAMBIGUATION] Analyzing element context:', {
          targetLine: startLine,
          targetElementType: targetLineContext?.elementType,
          targetContextScore: targetLineContext?.contextScore,
          allOccurrences: locationsWithContext.map((loc) => ({
            line: loc.line,
            elementType: loc.context.elementType,
            contextScore: loc.context.contextScore,
            hasId: loc.context.hasId,
            hasOnClick: loc.context.hasOnClick,
            linePreview: loc.context.lineContent.substring(0, 80),
          })),
        });

        // STRATEGY 1: Try exact line + column match (best case)
        const exactMatch = lineLocations.find(
          (loc) => loc.line === startLine && loc.columnIndex === startColumn,
        );

        if (exactMatch) {
          console.log('✅ [DISAMBIGUATION - EXACT] Found exact line + column match!', {
            foundAtLine: exactMatch.line,
            foundAtColumn: exactMatch.columnIndex,
            specifiedLine: startLine,
            specifiedColumn: startColumn,
            PROCEEDING: 'Using exact match',
          });
          // Coordinates are already correct - continue
        } else {
          // STRATEGY 2: Element-aware matching - prefer SAME element type near target line
          if (targetLineContext?.elementType) {
            const sameElementMatches = locationsWithContext.filter(
              (loc) =>
                loc.context.elementType === targetLineContext.elementType &&
                Math.abs(loc.line - startLine) <= 50,
            );

            if (sameElementMatches.length === 1) {
              // Only ONE match with same element type - SAFE to use!
              const match = sameElementMatches[0];
              console.log(
                '✅ [DISAMBIGUATION - ELEMENT TYPE] Found UNIQUE match with same element type!',
                {
                  elementType: targetLineContext.elementType,
                  foundAtLine: match.line,
                  foundAtColumn: match.columnIndex,
                  specifiedLine: startLine,
                  lineOffset: match.line - startLine,
                  confidence: 'HIGH - only one match with this element type',
                  PROCEEDING: 'Using element-type match',
                },
              );

              // Update coordinates
              cachedSelection = {
                ...cachedSelection,
                startLine: match.line,
                endLine: match.line + (endLine - startLine),
                startColumn: match.columnIndex,
                endColumn: match.columnIndex + originalText.length,
              };
            } else if (sameElementMatches.length > 1) {
              // Multiple matches with same element type - use context score to pick best
              console.warn(
                '⚠️ [DISAMBIGUATION - ELEMENT TYPE] Multiple matches with same element type - using context scoring',
                {
                  elementType: targetLineContext.elementType,
                  matchCount: sameElementMatches.length,
                  matches: sameElementMatches.map((m) => ({
                    line: m.line,
                    contextScore: m.context.contextScore,
                    hasId: m.context.hasId,
                    hasOnClick: m.context.hasOnClick,
                  })),
                },
              );

              // Sort by: 1) context score (higher is better), 2) proximity to target line
              const bestMatch = sameElementMatches.sort((a, b) => {
                // First, prefer higher context scores
                if (a.context.contextScore !== b.context.contextScore) {
                  return b.context.contextScore - a.context.contextScore;
                }
                // If scores are equal, prefer closer to target line
                return Math.abs(a.line - startLine) - Math.abs(b.line - startLine);
              })[0];

              console.log('✅ [DISAMBIGUATION - CONTEXT SCORE] Picked best match by context:', {
                foundAtLine: bestMatch.line,
                contextScore: bestMatch.context.contextScore,
                elementType: bestMatch.context.elementType,
                hasId: bestMatch.context.hasId,
                hasOnClick: bestMatch.context.hasOnClick,
                PROCEEDING: 'Using highest context score match',
              });

              // Update coordinates
              cachedSelection = {
                ...cachedSelection,
                startLine: bestMatch.line,
                endLine: bestMatch.line + (endLine - startLine),
                startColumn: bestMatch.columnIndex,
                endColumn: bestMatch.columnIndex + originalText.length,
              };
            } else {
              // No matches with same element type in ±50 lines - this is suspicious!
              console.error(
                '❌ [DISAMBIGUATION - ELEMENT TYPE MISMATCH] No matches with same element type!',
                {
                  targetElementType: targetLineContext.elementType,
                  targetLine: startLine,
                  availableElements: locationsWithContext.map((loc) => ({
                    line: loc.line,
                    elementType: loc.context.elementType,
                  })),
                  CRITICAL: 'Element type mismatch - coordinates may be very wrong',
                  decision: 'Falling back to proximity-based matching',
                },
              );

              // Fall through to old strategies (proximity-based)
            }
          }

          // STRATEGY 3: Check ±50 lines with same column offset (fallback)
          const nearbyWithColumnMatch = lineLocations.find(
            (loc) =>
              Math.abs(loc.line - startLine) <= 50 && Math.abs(loc.columnIndex - startColumn) <= 2,
          );

          if (nearbyWithColumnMatch && !cachedSelection.startLine) {
            console.log(
              '✅ [DISAMBIGUATION - NEARBY+COLUMN] Found nearby line with matching column:',
              {
                foundAtLine: nearbyWithColumnMatch.line,
                foundAtColumn: nearbyWithColumnMatch.columnIndex,
                specifiedLine: startLine,
                specifiedColumn: startColumn,
                lineOffset: nearbyWithColumnMatch.line - startLine,
                columnOffset: nearbyWithColumnMatch.columnIndex - startColumn,
                PROCEEDING: 'Using nearby match with correct column',
              },
            );
            // Update coordinates
            cachedSelection = {
              ...cachedSelection,
              startLine: nearbyWithColumnMatch.line,
              endLine: nearbyWithColumnMatch.line + (endLine - startLine),
              startColumn: nearbyWithColumnMatch.columnIndex,
              endColumn: nearbyWithColumnMatch.columnIndex + originalText.length,
            };
          }

          // STRATEGY 4: Just use nearest line within ±50 (ignore column for now)
          if (!cachedSelection.startLine || cachedSelection.startLine === startLine) {
            const nearbyOccurrence = lineLocations.find(
              (loc) => Math.abs(loc.line - startLine) <= 50,
            );

            if (nearbyOccurrence) {
              console.warn(
                '⚠️ [DISAMBIGUATION - NEARBY ONLY] Found nearby line but column mismatch:',
                {
                  foundAtLine: nearbyOccurrence.line,
                  foundAtColumn: nearbyOccurrence.columnIndex,
                  specifiedLine: startLine,
                  specifiedColumn: startColumn,
                  lineOffset: nearbyOccurrence.line - startLine,
                  columnOffset: nearbyOccurrence.columnIndex - startColumn,
                  WARNING: 'Column position different - may not be exact match',
                  PROCEEDING: 'Using as best guess',
                },
              );
              // Update coordinates
              cachedSelection = {
                ...cachedSelection,
                startLine: nearbyOccurrence.line,
                endLine: nearbyOccurrence.line + (endLine - startLine),
                startColumn: nearbyOccurrence.columnIndex,
                endColumn: nearbyOccurrence.columnIndex + originalText.length,
              };
            } else {
              // STRATEGY 5: No nearby match - find CLOSEST occurrence to specified line (anywhere in file)
              console.warn(
                '⚠️ [DISAMBIGUATION - FALLBACK] No occurrence in ±50 lines - finding CLOSEST match anywhere:',
                {
                  specifiedLine: startLine,
                  searchedRange: `${Math.max(0, startLine - 50)} to ${Math.min(allLines.length - 1, startLine + 50)}`,
                  allOccurrencesAt: lineLocations.map((loc) => loc.line),
                },
              );

              const closestOccurrence = lineLocations.reduce(
                (closest, loc) =>
                  Math.abs(loc.line - startLine) < Math.abs(closest.line - startLine)
                    ? loc
                    : closest,
                lineLocations[0],
              );

              console.warn('⚠️ [DISAMBIGUATION - CLOSEST] Using closest match as best guess:', {
                foundAtLine: closestOccurrence.line,
                foundAtColumn: closestOccurrence.columnIndex,
                specifiedLine: startLine,
                specifiedColumn: startColumn,
                lineOffset: closestOccurrence.line - startLine,
                columnOffset: closestOccurrence.columnIndex - startColumn,
                WARNING: 'Using furthest match - LLM coordinates may be very wrong',
                PROCEEDING: 'Using closest occurrence as fallback',
              });

              // Update coordinates to the closest occurrence
              cachedSelection = {
                ...cachedSelection,
                startLine: closestOccurrence.line,
                endLine: closestOccurrence.line + (endLine - startLine),
                startColumn: closestOccurrence.columnIndex,
                endColumn: closestOccurrence.columnIndex + originalText.length,
              };
            }
          }
        }
      }

      // NEW: Additional safety check - verify originalText is in the expected section
      // For HTML: check if we're in the right section (body, style, script)
      if (originalContent.includes('<body>') && originalContent.includes('</body>')) {
        const bodyStart = originalContent.indexOf('<body>');
        const bodyEnd = originalContent.indexOf('</body>');
        const styleStart = originalContent.indexOf('<style>');
        const styleEnd = originalContent.indexOf('</style>');
        const scriptStart = originalContent.indexOf('<script>');
        const scriptEnd = originalContent.indexOf('</script>');

        const originalTextPosition = originalContent.indexOf(originalText);

        // Determine which section the originalText is in
        let inBody = false;
        let inStyle = false;
        let inScript = false;

        if (bodyStart !== -1 && bodyEnd !== -1) {
          inBody = originalTextPosition >= bodyStart && originalTextPosition <= bodyEnd;
        }
        if (styleStart !== -1 && styleEnd !== -1) {
          inStyle = originalTextPosition >= styleStart && originalTextPosition <= styleEnd;
        }
        if (scriptStart !== -1 && scriptEnd !== -1) {
          inScript = originalTextPosition >= scriptStart && originalTextPosition <= scriptEnd;
        }

        console.log('🔍 [VALIDATION] Section detection:', {
          originalTextPosition,
          inBody,
          inStyle,
          inScript,
          sections: {
            body: bodyStart !== -1 ? `${bodyStart}-${bodyEnd}` : 'none',
            style: styleStart !== -1 ? `${styleStart}-${styleEnd}` : 'none',
            script: scriptStart !== -1 ? `${scriptStart}-${scriptEnd}` : 'none',
          },
        });

        // Warn if originalText contains HTML but is in style/script section
        const containsHTML = /<[^>]+>/.test(originalText);
        const containsCSS = /:\s*[^;]+;/.test(originalText);

        if (containsHTML && inStyle) {
          console.warn('⚠️ [VALIDATION WARNING] HTML-like text found in <style> section!', {
            originalText: originalText.substring(0, 100),
            warning: 'This might be in the wrong section',
          });
        }

        if (containsCSS && inBody) {
          console.warn('⚠️ [VALIDATION WARNING] CSS-like text found in <body> section!', {
            originalText: originalText.substring(0, 100),
            warning: 'Ensure this is inline style, not misplaced CSS rule',
          });
        }
      }

      // Extract the current text at the specified location
      let currentTextAtLocation = '';

      if (startLine === endLine) {
        // Single line selection
        currentTextAtLocation = lines[startLine]?.slice(startColumn, endColumn) || '';
      } else {
        // Multi-line selection
        const firstLinePart = lines[startLine]?.slice(startColumn) || '';
        const lastLinePart = lines[endLine]?.slice(0, endColumn) || '';
        const middleLines = lines.slice(startLine + 1, endLine);
        currentTextAtLocation = [firstLinePart, ...middleLines, lastLinePart].join('\n');
      }

      console.log('🔍 [VALIDATION] Text comparison:', {
        expectedOriginalText: cachedSelection.originalText.substring(0, 200),
        currentTextAtLocation: currentTextAtLocation.substring(0, 200),
        expectedLength: cachedSelection.originalText.length,
        currentLength: currentTextAtLocation.length,
        matches: currentTextAtLocation === cachedSelection.originalText,
        startLine,
        endLine,
        startColumn,
        endColumn,
      });

      // CRITICAL: If text doesn't match, search for it in a WIDE range (±50 lines)
      // This is especially important for React artifacts where code structure may shift
      if (currentTextAtLocation !== cachedSelection.originalText) {
        console.warn(
          '⚠️ [VALIDATION] Text mismatch - searching nearby lines with EXPANDED range...',
          {
            originalStartLine: startLine,
            originalEndLine: endLine,
            searchingRange: `${Math.max(0, startLine - 50)} to ${Math.min(lines.length - 1, endLine + 50)}`,
            mismatchReason: 'Will search ±50 lines to find exact originalText match',
          },
        );

        let foundMatch = false;
        let newStartLine = startLine;
        let newEndLine = endLine;
        let newStartColumn = startColumn;
        let newEndColumn = endColumn;

        // EXPANDED SEARCH: Search in a window of ±30 lines (was ±5)
        // This handles cases where React components or HTML structure has shifted significantly
        const searchWindowStart = Math.max(0, startLine - 50);
        const searchWindowEnd = Math.min(lines.length - 1, endLine + 50);

        for (let searchLine = searchWindowStart; searchLine <= searchWindowEnd; searchLine++) {
          // Try to find the originalText starting at this line
          if (startLine === endLine) {
            // Single-line search
            const line = lines[searchLine] || '';
            const columnIndex = line.indexOf(cachedSelection.originalText);

            if (columnIndex !== -1) {
              // Found it!
              newStartLine = searchLine;
              newEndLine = searchLine;
              newStartColumn = columnIndex;
              newEndColumn = columnIndex + cachedSelection.originalText.length;
              foundMatch = true;

              console.log('✅ [VALIDATION] Found originalText at different location!', {
                originalLine: startLine,
                foundAtLine: searchLine,
                lineOffset: searchLine - startLine,
                originalColumn: startColumn,
                foundAtColumn: columnIndex,
                columnOffset: columnIndex - startColumn,
              });
              break;
            }
          } else {
            // Multi-line search - check if the text spans multiple lines starting here
            const searchEndLine = Math.min(lines.length - 1, searchLine + (endLine - startLine));
            const potentialMatch = lines.slice(searchLine, searchEndLine + 1).join('\n');

            if (potentialMatch.includes(cachedSelection.originalText)) {
              // Found it! Now find exact position
              const matchStart = potentialMatch.indexOf(cachedSelection.originalText);

              // Calculate which line the match starts on
              const beforeMatch = potentialMatch.substring(0, matchStart);
              const newlinesBefore = (beforeMatch.match(/\n/g) || []).length;
              const startLineOffset = newlinesBefore;

              newStartLine = searchLine + startLineOffset;
              newStartColumn = matchStart - beforeMatch.lastIndexOf('\n') - 1;
              if (newStartColumn < 0) newStartColumn = matchStart; // First line case

              // Calculate end position
              const textLines = cachedSelection.originalText.split('\n');
              if (textLines.length === 1) {
                newEndLine = newStartLine;
                newEndColumn = newStartColumn + cachedSelection.originalText.length;
              } else {
                newEndLine = newStartLine + textLines.length - 1;
                newEndColumn = textLines[textLines.length - 1].length;
              }

              // CRITICAL: Verify the extracted text at these coordinates EXACTLY matches originalText
              // This prevents false positives from partial string matches
              let extractedText = '';
              if (newStartLine === newEndLine) {
                extractedText = lines[newStartLine]?.slice(newStartColumn, newEndColumn) || '';
              } else {
                const firstPart = lines[newStartLine]?.slice(newStartColumn) || '';
                const lastPart = lines[newEndLine]?.slice(0, newEndColumn) || '';
                const middleParts = lines.slice(newStartLine + 1, newEndLine);
                extractedText = [firstPart, ...middleParts, lastPart].join('\n');
              }

              if (extractedText === cachedSelection.originalText) {
                foundMatch = true;
                console.log(
                  '✅ [VALIDATION] Found multi-line originalText at different location!',
                  {
                    originalStartLine: startLine,
                    foundAtLine: newStartLine,
                    lineOffset: newStartLine - startLine,
                    verified: true,
                  },
                );
                break;
              } else {
                console.warn(
                  '⚠️ [VALIDATION] Coordinates calculated but text mismatch - continuing search',
                  {
                    searchLine,
                    expectedLength: cachedSelection.originalText.length,
                    extractedLength: extractedText.length,
                    expectedPreview: cachedSelection.originalText.substring(0, 50),
                    extractedPreview: extractedText.substring(0, 50),
                  },
                );
                // Continue searching - this was a false positive
              }
            }
          }
        }

        if (foundMatch) {
          // Update the coordinates to use the corrected location
          console.log('🔧 [VALIDATION] Correcting line/column numbers:', {
            before: { startLine, endLine, startColumn, endColumn },
            after: {
              startLine: newStartLine,
              endLine: newEndLine,
              startColumn: newStartColumn,
              endColumn: newEndColumn,
            },
            correction: 'Using corrected location for merge',
          });

          // Update the local variables that will be used in the merge
          // We need to reassign because they were declared with const
          // So we'll use the new variables in the rest of the function
          cachedSelection = {
            ...cachedSelection,
            startLine: newStartLine,
            endLine: newEndLine,
            startColumn: newStartColumn,
            endColumn: newEndColumn,
          };

          // Re-extract lines with corrected positions for validation
          const correctedLines = originalContent.split('\n');
          if (newStartLine === newEndLine) {
            currentTextAtLocation =
              correctedLines[newStartLine]?.slice(newStartColumn, newEndColumn) || '';
          } else {
            const firstLinePart = correctedLines[newStartLine]?.slice(newStartColumn) || '';
            const lastLinePart = correctedLines[newEndLine]?.slice(0, newEndColumn) || '';
            const middleLines = correctedLines.slice(newStartLine + 1, newEndLine);
            currentTextAtLocation = [firstLinePart, ...middleLines, lastLinePart].join('\n');
          }

          console.log('✅ [VALIDATION] Verified corrected location matches:', {
            matches: currentTextAtLocation === cachedSelection.originalText,
          });
        } else {
          // ±50 line search failed - try GLOBAL search across entire file
          console.warn('⚠️ [VALIDATION] Could not find originalText in ±50 line range', {
            searchedLines: `${searchWindowStart} to ${searchWindowEnd}`,
            originalText: cachedSelection.originalText.substring(0, 100),
            decision: 'Attempting GLOBAL search across entire file',
          });

          // GLOBAL SEARCH: Search the entire file for originalText
          let globalFoundMatch = false;
          let globalStartLine = -1;
          let globalEndLine = -1;
          let globalStartColumn = -1;
          let globalEndColumn = -1;

          // UNIFIED INTELLIGENT FUZZY MATCHER
          // Consolidates all fuzzy matching strategies into one intelligent system
          const intelligentFuzzyMatch = (
            line: string,
            searchLine: number,
            originalText: string,
          ):
            | { found: false }
            | {
                found: true;
                startLine: number;
                endLine: number;
                startColumn: number;
                endColumn: number;
                matchType: string;
                needsMultiLineExtension?: boolean;
              } => {
            // Strategy 1: Exact match (fastest)
            const exactMatch = line.indexOf(originalText);
            if (exactMatch !== -1) {
              return {
                found: true,
                startLine: searchLine,
                endLine: searchLine,
                startColumn: exactMatch,
                endColumn: exactMatch + originalText.length,
                matchType: 'EXACT',
              };
            }

            // Only apply fuzzy matching for strings >= 15 characters
            if (originalText.trim().length < 15) {
              return { found: false };
            }

            const trimmedOriginal = originalText.trim();
            const normalizedOriginal = normalizeForComparison(trimmedOriginal);

            // Strategy 2: Normalized match (handles quotes/escaping)
            const normalizedLine = normalizeForComparison(line);
            const normalizedMatch = normalizedLine.indexOf(normalizedOriginal);
            if (normalizedMatch !== -1) {
              const startCol = line.indexOf(line.trim());
              return {
                found: true,
                startLine: searchLine,
                endLine: searchLine,
                startColumn: startCol,
                endColumn: line.length,
                matchType: 'NORMALIZED',
              };
            }

            // Strategy 3: Prefix match (handles truncated text)
            if (trimmedOriginal.length >= 20 && line.trim().startsWith(trimmedOriginal)) {
              const startCol = line.indexOf(line.trim());
              return {
                found: true,
                startLine: searchLine,
                endLine: searchLine,
                startColumn: startCol,
                endColumn: line.length,
                matchType: 'PREFIX',
              };
            }

            // Strategy 4: Contains match (handles partial attribute values)
            if (trimmedOriginal.length >= 20 && line.includes(trimmedOriginal)) {
              const matchIndex = line.indexOf(trimmedOriginal);
              let endColumn = matchIndex + trimmedOriginal.length;

              // Extend to closing quote if this is an attribute
              const attributeMatch = trimmedOriginal.match(/^(\w+)="(.*)$/);
              if (attributeMatch) {
                const afterMatch = line.substring(endColumn);
                const closingQuote = afterMatch.indexOf('"');
                if (closingQuote !== -1) {
                  endColumn += closingQuote + 1;
                }
              }

              return {
                found: true,
                startLine: searchLine,
                endLine: searchLine,
                startColumn: matchIndex,
                endColumn: endColumn,
                matchType: 'CONTAINS',
              };
            }

            // Strategy 5: Attribute pattern match (handles truncated attributes)
            const endsWithQuote = trimmedOriginal.endsWith('"');
            const hasAttributePattern = /(\w+)="[^"]*"$/.test(trimmedOriginal);
            if (endsWithQuote && hasAttributePattern) {
              const attrMatch = trimmedOriginal.match(/(\w+)="([^"]*)"$/);
              if (attrMatch) {
                const [, attrName, partialValue] = attrMatch;
                const attrPattern = new RegExp(
                  `${attrName}="[^"]*${partialValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"]*"`,
                );
                const match = line.match(attrPattern);
                if (match && match.index !== undefined) {
                  return {
                    found: true,
                    startLine: searchLine,
                    endLine: searchLine,
                    startColumn: match.index,
                    endColumn: match.index + match[0].length,
                    matchType: 'TRUNCATED_ATTR',
                  };
                }
              }
            }

            // Strategy 6: CSS class pattern match (handles partial CSS classes)
            const cssPattern =
              /(bg-\w+-\d+|text-\w+|hover:\S+|rounded-\w+|shadow\w*|transition|font-\w+|py-\d+|px-\d+|opacity-\d+)/g;
            const originalClasses = trimmedOriginal.match(cssPattern);
            if (originalClasses && originalClasses.length >= 2) {
              const normalizedOrigClasses = originalClasses.map((c) =>
                c
                  .replace(/^hover:/, '')
                  .replace(/"/g, '')
                  .trim(),
              );
              const lineClasses = line.match(cssPattern);
              if (lineClasses && lineClasses.length >= normalizedOrigClasses.length) {
                const normalizedLineClasses = lineClasses.map((c) =>
                  c
                    .replace(/^hover:/, '')
                    .replace(/"/g, '')
                    .trim(),
                );
                let matchCount = 0;
                for (const origClass of normalizedOrigClasses) {
                  if (
                    normalizedLineClasses.some(
                      (lc) => lc.includes(origClass) || origClass.includes(lc),
                    )
                  ) {
                    matchCount++;
                  }
                }
                if (matchCount / normalizedOrigClasses.length >= 0.7) {
                  // CRITICAL: For CSS patterns in strings, find the EXACT string boundaries
                  // Don't search for brackets - just find where the quoted string ends
                  // Pattern: ? "bg-cyan-500 hover:bg-cyan-400 text-white"
                  const ternaryMatch = line.match(/[?:]\s*"([^"]*)"/);
                  if (ternaryMatch && ternaryMatch.index !== undefined) {
                    // Found a ternary with quoted string containing CSS classes
                    const matchStart = ternaryMatch.index;
                    const matchEnd = matchStart + ternaryMatch[0].length;

                    return {
                      found: true,
                      startLine: searchLine,
                      endLine: searchLine,
                      startColumn: matchStart,
                      endColumn: matchEnd,
                      matchType: 'CSS_PARTIAL',
                    };
                  }

                  // Fallback: className attribute
                  const classStart = line.indexOf('className=');
                  if (classStart !== -1) {
                    return {
                      found: true,
                      startLine: searchLine,
                      endLine: searchLine,
                      startColumn: classStart,
                      endColumn: line.length,
                      matchType: 'CSS_PARTIAL',
                      needsMultiLineExtension: true,
                    };
                  }
                }
              }
            }

            // Strategy 7: Template literal pattern match (handles malformed templates)
            const looksLikeTemplate =
              (trimmedOriginal.includes('${') || trimmedOriginal.includes('`')) &&
              (trimmedOriginal.includes('\\n') || trimmedOriginal.includes('\\"'));
            if (looksLikeTemplate && trimmedOriginal.length >= 30) {
              let coreContent = trimmedOriginal
                .replace(/^["']|["']$/g, '')
                .replace(/\\n[`}]+["']?$/g, '');
              coreContent = coreContent.replace(/\\n/g, '\n').replace(/\\"/g, '"');

              const patterns: string[] = [];
              const comparisonMatch = coreContent.match(/(\w+)\s*===\s*["']([^"']+)["']/);
              if (comparisonMatch)
                patterns.push(`${comparisonMatch[1]}\\s*===\\s*["']${comparisonMatch[2]}["']`);

              const includesMatch = coreContent.match(
                /["']([^"']*)['"]\s*\.\s*includes\s*\(\s*(\w+)\s*\)/,
              );
              if (includesMatch)
                patterns.push(
                  `["']${includesMatch[1]}["']\\s*\\.\\s*includes\\s*\\(\\s*${includesMatch[2]}\\s*\\)`,
                );

              const cssMatch = coreContent.match(/(bg-\w+-\d+|text-\w+)/g);
              if (cssMatch && cssMatch.length >= 2) patterns.push(cssMatch.slice(0, 2).join('.*'));

              if (patterns.length >= 2) {
                const combinedPattern = new RegExp(patterns.join('.*'), 'i');
                if (combinedPattern.test(line)) {
                  const classNameStart = line.indexOf('className=');
                  if (classNameStart !== -1) {
                    return {
                      found: true,
                      startLine: searchLine,
                      endLine: searchLine,
                      startColumn: classNameStart,
                      endColumn: line.length,
                      matchType: 'TEMPLATE_PATTERN',
                      needsMultiLineExtension: true,
                    };
                  }
                }
              }
            }

            return { found: false };
          };

          // Try to find it anywhere in the file using intelligent fuzzy matching
          for (let searchLine = 0; searchLine < lines.length; searchLine++) {
            if (cachedSelection.originalText.indexOf('\n') === -1) {
              // Single-line text
              const line = lines[searchLine];
              const matchResult = intelligentFuzzyMatch(
                line,
                searchLine,
                cachedSelection.originalText,
              );

              if (matchResult.found) {
                globalStartLine = matchResult.startLine;
                globalEndLine = matchResult.endLine;
                globalStartColumn = matchResult.startColumn;
                globalEndColumn = matchResult.endColumn;

                // Handle multi-line extensions for CSS/template patterns
                if (matchResult.needsMultiLineExtension) {
                  // Search forward to find closing bracket/backtick
                  for (
                    let endSearchLine = searchLine;
                    endSearchLine < Math.min(searchLine + 15, lines.length);
                    endSearchLine++
                  ) {
                    const endLine = lines[endSearchLine];
                    const closingIndex = endLine.search(/[`})\]]/);
                    if (closingIndex !== -1) {
                      globalEndLine = endSearchLine;
                      globalEndColumn = closingIndex + 1;
                      break;
                    }
                  }
                }

                globalFoundMatch = true;
                console.log(
                  `✅ [INTELLIGENT FUZZY MATCH - ${matchResult.matchType}] Found at line ${searchLine}`,
                );
                break;
              }
              // All fuzzy matching logic is now handled by intelligentFuzzyMatch above
            } else {
              // Multi-line text
              // CRITICAL: Normalize originalText to handle literal \n strings before splitting
              const normalizedOriginalText = normalizeForComparison(cachedSelection.originalText);
              const textLines = normalizedOriginalText.split('\n');
              const searchEndLine = Math.min(lines.length - 1, searchLine + textLines.length - 1);

              // Build potential match
              const potentialLines = lines.slice(searchLine, searchEndLine + 1);
              const potentialMatch = potentialLines.join('\n');

              if (potentialMatch === normalizedOriginalText) {
                // Exact match found
                globalStartLine = searchLine;
                globalEndLine = searchEndLine;
                globalStartColumn = 0;
                globalEndColumn = lines[searchEndLine].length;
                globalFoundMatch = true;
                console.log(
                  '✅ [GLOBAL SEARCH] Found multi-line originalText starting at line',
                  searchLine,
                );
                break;
              } else if (potentialMatch.includes(normalizedOriginalText)) {
                // Text found but need to calculate exact position
                const matchStart = potentialMatch.indexOf(normalizedOriginalText);
                const beforeMatch = potentialMatch.substring(0, matchStart);
                const newlinesBefore = (beforeMatch.match(/\n/g) || []).length;

                globalStartLine = searchLine + newlinesBefore;
                globalStartColumn = matchStart - beforeMatch.lastIndexOf('\n') - 1;
                if (globalStartColumn < 0) globalStartColumn = matchStart;

                const textLineCount = textLines.length;
                if (textLineCount === 1) {
                  globalEndLine = globalStartLine;
                  globalEndColumn = globalStartColumn + normalizedOriginalText.length;
                } else {
                  globalEndLine = globalStartLine + textLineCount - 1;
                  globalEndColumn = textLines[textLines.length - 1].length;
                }

                // Verify extraction
                let extracted = '';
                if (globalStartLine === globalEndLine) {
                  extracted =
                    lines[globalStartLine]?.slice(globalStartColumn, globalEndColumn) || '';
                } else {
                  const firstPart = lines[globalStartLine]?.slice(globalStartColumn) || '';
                  const lastPart = lines[globalEndLine]?.slice(0, globalEndColumn) || '';
                  const middleParts = lines.slice(globalStartLine + 1, globalEndLine);
                  extracted = [firstPart, ...middleParts, lastPart].join('\n');
                }

                if (extracted === normalizedOriginalText) {
                  globalFoundMatch = true;
                  console.log(
                    '✅ [GLOBAL SEARCH] Found originalText with calculated coordinates at line',
                    globalStartLine,
                  );
                  break;
                }
                // If verification failed, continue to fuzzy matching below
              }

              // FUZZY MATCH for multi-line: Try fuzzy matching on the potentialMatch we just built
              // Only attempt fuzzy matching if we haven't found an exact match yet
              if (!globalFoundMatch && textLines.length > 0) {
                console.log(
                  '🔍 [FUZZY MULTI-LINE] Attempting fuzzy match at searchLine',
                  searchLine,
                  {
                    potentialLinesCount: potentialLines.length,
                    expectedLineCount: textLines.length,
                    potentialFirstLine: potentialLines[0]?.trim().substring(0, 50),
                    originalFirstLine: textLines[0]?.trim().substring(0, 50),
                  },
                );

                const originalFirstLine = textLines[0].trim();
                const actualFirstLine = potentialLines[0]?.trim() || '';

                // CRITICAL: For multi-line blocks, check if first line looks like a CSS selector or code block start
                const looksLikeCSSBlock = originalFirstLine.endsWith('{') && textLines.length > 2;
                const looksFunctionOrBlock =
                  originalFirstLine.match(/^(function|const|let|var|if|for|while)\s+/) ||
                  originalFirstLine.endsWith('{') ||
                  originalFirstLine.endsWith('(');

                // For CSS blocks or code blocks, reduce minimum length requirement to 5 characters
                const minLengthRequired = looksLikeCSSBlock || looksFunctionOrBlock ? 5 : 20;

                // FUZZY MATCH 1: Exact prefix match
                if (
                  actualFirstLine.length > 0 &&
                  originalFirstLine.length >= minLengthRequired &&
                  actualFirstLine.startsWith(originalFirstLine)
                ) {
                  // Found a fuzzy match - use full lines
                  globalStartLine = searchLine;
                  globalEndLine = Math.min(lines.length - 1, searchLine + textLines.length - 1);
                  globalStartColumn = 0;
                  globalEndColumn = lines[globalEndLine]?.length || 0;
                  globalFoundMatch = true;
                  console.log(
                    '✅ [FUZZY MULTI-LINE SEARCH] Found multi-line text starting with originalText at line',
                    searchLine,
                    {
                      originalFirstLineLength: originalFirstLine.length,
                      actualFirstLineLength: actualFirstLine.length,
                      match: 'PREFIX',
                      expectedLines: textLines.length,
                      minimumLength: minLengthRequired,
                      isCSSBlock: looksLikeCSSBlock,
                      isFunctionOrBlock: looksFunctionOrBlock,
                    },
                  );
                  break;
                }

                // FUZZY MATCH 2 for multi-line: Normalize and compare
                const normalizedOriginalFirstLine = normalizeForComparison(originalFirstLine);
                const normalizedActualFirstLine = normalizeForComparison(actualFirstLine);

                // ALSO check if the FULL potentialMatch is close to normalizedOriginalText
                const normalizedPotentialMatch = normalizeForComparison(potentialMatch);

                if (
                  actualFirstLine.length > 0 &&
                  normalizedOriginalFirstLine.length >= minLengthRequired &&
                  (normalizedActualFirstLine.startsWith(normalizedOriginalFirstLine) ||
                    normalizedActualFirstLine.includes(normalizedOriginalFirstLine) ||
                    normalizedPotentialMatch.startsWith(normalizedOriginalText))
                ) {
                  // Found a normalized fuzzy match
                  globalStartLine = searchLine;
                  globalEndLine = Math.min(lines.length - 1, searchLine + textLines.length - 1);
                  globalStartColumn = 0;
                  globalEndColumn = lines[globalEndLine]?.length || 0;
                  globalFoundMatch = true;
                  console.log(
                    '✅ [FUZZY MULTI-LINE SEARCH - NORMALIZED] Found multi-line text with normalized match at line',
                    searchLine,
                    {
                      originalFirstLine: originalFirstLine.substring(0, 50),
                      normalizedOriginalFirstLine: normalizedOriginalFirstLine.substring(0, 50),
                      actualFirstLine: actualFirstLine.substring(0, 50),
                      normalizedActualFirstLine: normalizedActualFirstLine.substring(0, 50),
                      match: 'NORMALIZED',
                      expectedLines: textLines.length,
                    },
                  );
                  break;
                }

                // FUZZY MATCH 3 for multi-line: TRUNCATED TEXT (handles incomplete last line)
                // Example: "h1 {\ncolor: #2563e" (truncated) should match "h1 {\n  color: #2563eb;" (complete)
                // Strategy: Check if the LAST line of originalText is truncated (< 10 chars or incomplete syntax)
                const originalLastLine = textLines[textLines.length - 1].trim();
                const looksLikeTruncatedLastLine =
                  originalLastLine.length < 10 || // Very short last line
                  originalLastLine.match(/[:#][a-f0-9]{1,5}$/i) || // Incomplete hex color like #2563e
                  originalLastLine.endsWith(':') || // Incomplete CSS property
                  originalLastLine.match(/\w+\s*\($/) || // Incomplete function call
                  (!originalLastLine.endsWith(';') && !originalLastLine.endsWith('}')); // CSS without ending

                if (
                  actualFirstLine.length > 0 &&
                  originalFirstLine.length >= Math.min(minLengthRequired, 10) && // Use lower threshold for truncated text
                  actualFirstLine.startsWith(originalFirstLine) &&
                  looksLikeTruncatedLastLine
                ) {
                  // Found a match! Since the last line is truncated, we need to find where the block actually ends
                  console.log(
                    '🔍 [FUZZY MULTI-LINE SEARCH - TRUNCATED] Detected truncated multi-line text!',
                    {
                      originalFirstLine: originalFirstLine.substring(0, 50),
                      originalLastLine: originalLastLine,
                      actualFirstLine: actualFirstLine.substring(0, 50),
                      looksLikeTruncatedLastLine,
                      reason: 'Last line appears incomplete - extending to find actual end',
                    },
                  );

                  // Start from the matched line
                  globalStartLine = searchLine;

                  // CRITICAL: Find the actual start column by detecting where the trimmed content begins
                  // The originalText may have indentation stripped, so we need to find where it actually starts
                  const actualLineRaw = lines[searchLine] || '';
                  const indentMatch = actualLineRaw.match(/^(\s*)/);
                  globalStartColumn = indentMatch ? indentMatch[1].length : 0;

                  // Search forward to find the actual end of the block
                  // For CSS: look for } or completion of the rule
                  // For general code: look for logical boundaries
                  let foundEnd = false;
                  for (
                    let endSearchLine = searchLine + textLines.length - 1;
                    endSearchLine < Math.min(searchLine + textLines.length + 5, lines.length);
                    endSearchLine++
                  ) {
                    const endLineContent = lines[endSearchLine]?.trim() || '';

                    // Check if this line completes the truncated text
                    // For CSS: look for lines ending with ; or }
                    // For general code: look for complete statements
                    const looksComplete =
                      endLineContent.endsWith(';') ||
                      endLineContent.endsWith('}') ||
                      endLineContent.endsWith(')') ||
                      (endLineContent.match(/[:#][a-f0-9]{6}/i) && // Complete hex color
                        endLineContent.endsWith(';'));

                    if (looksComplete) {
                      globalEndLine = endSearchLine;
                      globalEndColumn = lines[endSearchLine]?.length || 0;
                      foundEnd = true;
                      globalFoundMatch = true;

                      console.log(
                        '✅ [FUZZY MULTI-LINE SEARCH - TRUNCATED] Found complete block ending!',
                        {
                          startLine: globalStartLine,
                          endLine: globalEndLine,
                          totalLines: globalEndLine - globalStartLine + 1,
                          expectedLines: textLines.length,
                          extendedBy: globalEndLine - (searchLine + textLines.length - 1),
                          endLinePreview: endLineContent.substring(0, 50),
                        },
                      );
                      break;
                    }
                  }

                  if (foundEnd) {
                    break; // Exit the main search loop
                  } else {
                    // Couldn't find a clear end - use expected line count as fallback
                    globalEndLine = Math.min(lines.length - 1, searchLine + textLines.length - 1);
                    globalEndColumn = lines[globalEndLine]?.length || 0;
                    globalFoundMatch = true;
                    console.warn(
                      '⚠️ [FUZZY MULTI-LINE SEARCH - TRUNCATED FALLBACK] Could not find clear end - using expected line count',
                      {
                        startLine: globalStartLine,
                        endLine: globalEndLine,
                        totalLines: globalEndLine - globalStartLine + 1,
                      },
                    );
                    break;
                  }
                }
              }
            }
          }

          if (globalFoundMatch) {
            // Use the globally found location
            console.log('🌍 [GLOBAL SEARCH SUCCESS] Found originalText - using actual location:', {
              providedCoordinates: { startLine, endLine, startColumn, endColumn },
              actualLocation: {
                startLine: globalStartLine,
                endLine: globalEndLine,
                startColumn: globalStartColumn,
                endColumn: globalEndColumn,
              },
              offset: {
                lines: globalStartLine - startLine,
                message: 'LLM provided coordinates were off - using correct location',
              },
            });

            // CRITICAL: Extract what's currently at the CORRECTED coordinates
            // This is the ACTUAL text that exists in the artifact
            const currentLines = originalContent.split('\n');
            let currentTextAtCoords = '';

            if (globalStartLine === globalEndLine) {
              currentTextAtCoords =
                currentLines[globalStartLine]?.slice(globalStartColumn, globalEndColumn) || '';
            } else {
              const firstPart = currentLines[globalStartLine]?.slice(globalStartColumn) || '';
              const lastPart = currentLines[globalEndLine]?.slice(0, globalEndColumn) || '';
              const middleParts = currentLines.slice(globalStartLine + 1, globalEndLine);
              currentTextAtCoords = [firstPart, ...middleParts, lastPart].join('\n');
            }

            // CRITICAL FIX: Update cachedSelection.originalText to match what was actually found
            // This is essential when fuzzy matching extends truncated attributes
            // e.g., "hover" becomes "hover:opacity-80"
            cachedSelection = {
              ...cachedSelection,
              startLine: globalStartLine,
              endLine: globalEndLine,
              startColumn: globalStartColumn,
              endColumn: globalEndColumn,
              originalText: currentTextAtCoords, // Use the FULL text, not the truncated LLM version
            };

            console.warn('🔍 [VALIDATION] Text at CORRECTED coordinates:', {
              currentTextAtCoords: currentTextAtCoords.substring(0, 200),
              updateContent: updateContent.substring(0, 200),
              areIdentical: currentTextAtCoords === updateContent,
              WARNING:
                currentTextAtCoords === updateContent
                  ? '⚠️ UPDATE CONTENT SAME AS CURRENT - NO CHANGE NEEDED!'
                  : 'Different - will proceed with replacement',
            });

            // If the text at coordinates is identical to updateContent, skip the update
            if (currentTextAtCoords === updateContent) {
              console.log(
                '⏭️ [VALIDATION] Update content identical to current content - skipping update',
              );
              return originalContent;
            }
          } else {
            // FINAL FALLBACK: Could not find originalText anywhere
            console.error(
              '🚨 [GLOBAL SEARCH FAILED] Could not find originalText anywhere in file',
              {
                originalText: cachedSelection.originalText.substring(0, 100),
                decision: 'Using original coordinates as last resort',
                reason: 'originalText may have been replaced in previous update',
                WARNING: 'HIGH RISK OF DUPLICATION - Proceeding with provided coordinates',
                coordinates: {
                  startLine,
                  endLine,
                  startColumn,
                  endColumn,
                },
              },
            );

            // CRITICAL: Check if we're about to create a duplication with FALLBACK coordinates
            // Extract what's currently at the specified coordinates
            const currentLines = originalContent.split('\n');
            let currentTextAtCoords = '';

            if (startLine === endLine) {
              currentTextAtCoords = currentLines[startLine]?.slice(startColumn, endColumn) || '';
            } else {
              const firstPart = currentLines[startLine]?.slice(startColumn) || '';
              const lastPart = currentLines[endLine]?.slice(0, endColumn) || '';
              const middleParts = currentLines.slice(startLine + 1, endLine);
              currentTextAtCoords = [firstPart, ...middleParts, lastPart].join('\n');
            }

            console.warn('🔍 [VALIDATION] Text at FALLBACK coordinates:', {
              currentTextAtCoords: currentTextAtCoords.substring(0, 200),
              updateContent: updateContent.substring(0, 200),
              areIdentical: currentTextAtCoords === updateContent,
              WARNING:
                currentTextAtCoords === updateContent
                  ? '⚠️ UPDATE CONTENT SAME AS CURRENT - NO CHANGE NEEDED!'
                  : 'Different - will proceed with replacement',
            });

            // If the text at coordinates is identical to updateContent, skip the update
            if (currentTextAtCoords === updateContent) {
              console.log(
                '⏭️ [VALIDATION] Update content identical to current content - skipping update',
              );
              return originalContent;
            }

            // Continue with the original coordinates - they're our best guess
            // The pre-merge duplication check (lines 636-677) will catch any duplication issues
          }
        }
      } else if (skipValidation) {
        // In sequential mode, we found originalText and it matches
        console.log('✅ [VALIDATION PASSED - SEQUENTIAL MODE] Original text found and located');
      } else {
        // Non-sequential mode and text matches exactly
        console.log('✅ [VALIDATION PASSED] Original text matches - safe to apply update');
      }
    } // END: LLM validation block (cachedSelection.source !== 'user')
  } else {
    console.warn('⚠️ [VALIDATION SKIPPED] No originalText in selection context');
  }

  // Re-extract line/column numbers (may have been corrected above)
  // NOTE: Using 'let' instead of 'const' because these may be updated if pre-merge validation finds incomplete coordinates
  let finalStartLine = cachedSelection.startLine;
  let finalEndLine = cachedSelection.endLine;
  let finalStartColumn = cachedSelection.startColumn;
  let finalEndColumn = cachedSelection.endColumn;

  // 🚨🚨🚨 CRITICAL PRE-MERGE VALIDATION (MOVED HERE - RUNS FOR BOTH SINGLE AND MULTI-LINE)
  // Verify that coordinates extract the COMPLETE originalText
  // This catches incomplete coordinates (e.g., startColumn in middle of element)
  if (cachedSelection?.originalText && cachedSelection.source !== 'user') {
    let extractedAtCoordinates = '';

    if (finalStartLine === finalEndLine) {
      extractedAtCoordinates = lines[finalStartLine]?.slice(finalStartColumn, finalEndColumn) || '';
    } else {
      const firstPart = lines[finalStartLine]?.slice(finalStartColumn) || '';
      const lastPart = lines[finalEndLine]?.slice(0, finalEndColumn) || '';
      const middleParts = lines.slice(finalStartLine + 1, finalEndLine);
      extractedAtCoordinates = [firstPart, ...middleParts, lastPart].join('\n');
    }

    // Normalize for comparison
    const normalizeText = (text: string) =>
      text
        .split('\n')
        .map((l) => l.trimEnd())
        .join('\n');
    const normalizedExtracted = normalizeText(extractedAtCoordinates);
    const normalizedOriginal = normalizeText(cachedSelection.originalText);

    if (normalizedExtracted !== normalizedOriginal) {
      console.error(
        '🚨 [PRE-MERGE CRITICAL] Extracted text does NOT match complete originalText!',
        {
          extractedLength: extractedAtCoordinates.length,
          expectedLength: cachedSelection.originalText.length,
          extractedFirstLine: extractedAtCoordinates.split('\n')[0],
          expectedFirstLine: cachedSelection.originalText.split('\n')[0],
          extractedPreview: extractedAtCoordinates.substring(0, 200),
          expectedPreview: cachedSelection.originalText.substring(0, 200),
          coordinates: {
            startLine: finalStartLine,
            endLine: finalEndLine,
            startColumn: finalStartColumn,
            endColumn: finalEndColumn,
          },
          PROBLEM: 'Coordinates are INCOMPLETE - missing beginning or end of element',
          FIX: 'Searching entire document for COMPLETE originalText',
        },
      );

      // FORCE FULL DOCUMENT SEARCH for complete originalText
      const fullTextIndex = originalContent.indexOf(cachedSelection.originalText);

      if (fullTextIndex !== -1) {
        // Found complete text! Recalculate coordinates
        const textBefore = originalContent.substring(0, fullTextIndex);
        const newStartLine = textBefore.split('\n').length - 1;
        const lineStartIndex = textBefore.lastIndexOf('\n') + 1;
        const newStartColumn = fullTextIndex - lineStartIndex;

        const originalTextLines = cachedSelection.originalText.split('\n');
        const newEndLine = newStartLine + originalTextLines.length - 1;
        const newEndColumn =
          originalTextLines.length === 1
            ? newStartColumn + cachedSelection.originalText.length
            : originalTextLines[originalTextLines.length - 1].length;

        console.log(
          '✅ [PRE-MERGE FIX] Found COMPLETE originalText - using corrected coordinates:',
          {
            oldCoords: {
              startLine: finalStartLine,
              endLine: finalEndLine,
              startColumn: finalStartColumn,
              endColumn: finalEndColumn,
            },
            newCoords: {
              startLine: newStartLine,
              endLine: newEndLine,
              startColumn: newStartColumn,
              endColumn: newEndColumn,
            },
            lineDiff: newStartLine - finalStartLine,
            columnDiff: newStartColumn - finalStartColumn,
          },
        );

        // Update coordinates
        finalStartLine = newStartLine;
        finalEndLine = newEndLine;
        finalStartColumn = newStartColumn;
        finalEndColumn = newEndColumn;

        // Also update cachedSelection for consistency
        cachedSelection = {
          ...cachedSelection,
          startLine: newStartLine,
          endLine: newEndLine,
          startColumn: newStartColumn,
          endColumn: newEndColumn,
        };
      } else {
        console.error('❌ [PRE-MERGE FATAL] originalText NOT FOUND anywhere in document!', {
          originalText: cachedSelection.originalText.substring(0, 300),
          REFUSING: 'Cannot proceed - text does not exist in artifact',
        });
        return originalContent;
      }
    } else {
      console.log('✅ [PRE-MERGE VALIDATION] Extracted text MATCHES complete originalText');
    }
  }

  console.log('📝 [MERGE CONTENT] What we are replacing:', {
    originalContentPreview: originalContent.substring(0, 300),
    updateContentPreview: updateContent.substring(0, 300),
    lineBeingModified: finalStartLine,
    currentLineContent: lines[finalStartLine],
    selectedTextInLine: lines[finalStartLine]?.substring(finalStartColumn, finalEndColumn),
  });

  // console.log(
  //   'updateContent',
  //   updateContent,
  //   finalStartLine,
  //   finalEndLine,
  //   finalStartColumn,
  //   finalEndColumn,
  // );
  // console.log('updateLines', updateLines);

  console.log('🔀 [MERGE PATH DECISION]:', {
    finalStartLine,
    finalEndLine,
    areEqual: finalStartLine === finalEndLine,
    willUsePath: finalStartLine === finalEndLine ? 'SINGLE-LINE' : 'MULTI-LINE',
    CRITICAL: 'This determines which merge logic runs',
  });

  if (finalStartLine === finalEndLine) {
    console.log('📍 [SINGLE-LINE PATH] Entering single-line merge logic');
    // Single-line selection: replace only the substring
    const line = lines[finalStartLine] || '';
    let before = line.slice(0, finalStartColumn);
    const after = line.slice(finalEndColumn);

    // 🛡️ CRITICAL COLUMN COORDINATE VALIDATION
    // Verify that the selected text actually exists at the specified column positions
    const selectedText = line.slice(finalStartColumn, finalEndColumn);
    const reconstructedLine = before + selectedText + after;

    console.log('🔍 [COLUMN VALIDATION]:', {
      lineNumber: finalStartLine,
      originalLine: line,
      reconstructedLine: reconstructedLine,
      linesMatch: reconstructedLine === line,
      selectedText: selectedText,
      columnRange: `[${finalStartColumn}:${finalEndColumn}]`,
    });

    // If reconstruction doesn't match, the column coordinates are wrong
    if (reconstructedLine !== line) {
      console.error('❌ [CRITICAL ERROR] Column coordinates are INCORRECT!', {
        originalLine: `"${line}"`,
        before: `"${before}"`,
        selectedText: `"${selectedText}"`,
        after: `"${after}"`,
        reconstructed: `"${reconstructedLine}"`,
        problem: 'before + selected + after does not equal original line',
        coordinates: { finalStartColumn, finalEndColumn },
        REFUSING: 'Cannot safely merge with wrong column coordinates',
      });

      // Return original content unchanged - DO NOT apply merge with wrong coordinates
      return originalContent;
    }

    console.log('✅ [COLUMN VALIDATION PASSED] Coordinates are correct');

    console.log('🎯 [SINGLE LINE UPDATE]:', {
      lineNumber: finalStartLine,
      originalLine: line,
      selectedPortion: line.slice(finalStartColumn, finalEndColumn),
      before: before,
      after: after,
      updateContent: updateContent,
      willBecome: before + updateContent + after,
    });

    console.log(
      'updateContent artifactutlis',
      updateContent,
      'before:',
      before,
      'after:',
      after,
      finalStartLine,
      finalEndLine,
    );

    // we need to handle it as a multi-line replacement
    // NOTE: updateLines is already declared at line 649, don't redeclare it here
    console.log('updateLinesLength', updateLines.length);

    // 🔍 REACT SAFETY CHECK: Detect if we're about to create duplicate/nested code
    // This happens when the first line of updateContent duplicates what's in 'before'
    if (updateContent.includes('\n') && updateLines.length > 0 && before.trim()) {
      const beforeTrimmed = before.trim();
      const firstUpdateLineTrimmed = updateLines[0].trim();

      // Check if the first line of the update starts with the same text as 'before'
      // This would create: "const [todos, setTodos] = useState([{const [todos, setTodos] = useState(["
      if (firstUpdateLineTrimmed.startsWith(beforeTrimmed)) {
        console.error('🚨 DUPLICATE/NESTED CODE DETECTED!', {
          before: `"${before}"`,
          firstUpdateLine: `"${updateLines[0]}"`,
          problem: 'First update line contains the "before" text - would create nesting',
          FIXING: 'Will remove "before" prefix to prevent duplication',
        });

        // The update already contains the full line - don't add 'before' prefix
        before = '';
      }

      // ADDITIONAL CHECK: If 'before' contains significant code (not just whitespace/punctuation)
      // and the first update line also contains that code, we're likely about to duplicate
      const beforeCode = before.replace(/[\s{[(]/g, '').substring(0, 20); // Extract meaningful chars
      if (beforeCode.length > 5 && firstUpdateLineTrimmed.includes(beforeCode)) {
        console.error('🚨 DUPLICATE CODE PATTERN DETECTED!', {
          beforeCode: `"${beforeCode}"`,
          firstUpdateLine: `"${updateLines[0]}"`,
          problem: 'First update line contains code from "before" - likely duplication',
          FIXING: 'Clearing "before" to use update content as-is',
        });
        before = '';
      }

      // CRITICAL CHECK: If 'before' is just whitespace/indentation and the first update line
      // contains complete code (not a continuation), the update is likely a full replacement
      if (before.trim() === '' && firstUpdateLineTrimmed.length > 10) {
        // Check if the current line (with 'before' + what we're replacing) forms complete code
        const currentLineComplete = line.trim();
        // Check if first update line could be the start of that same code
        if (
          currentLineComplete.length > 0 &&
          firstUpdateLineTrimmed.substring(0, 20) === currentLineComplete.substring(0, 20)
        ) {
          console.error('🚨 FULL LINE REPLACEMENT DETECTED!', {
            beforeIsIndentation: `"${before}"`,
            firstUpdateLine: `"${updateLines[0]}"`,
            currentLine: `"${currentLineComplete}"`,
            problem: 'Update starts with same code as current line - this is a replacement',
            FIXING: 'The update already includes indentation, clearing "before"',
          });
          before = '';
        }
      }
    }

    if (updateContent.includes('\n') && updateLines.length > 1) {
      const firstLine = before + updateLines[0];
      const lastLine = updateLines[updateLines.length - 1] + after;
      const middleLines = updateLines.slice(1, -1);

      console.log('Multi-line update in single-line selection:', {
        before: `"${before}"`,
        after: `"${after}"`,
        firstLine: `"${firstLine}"`,
        middleLines,
        lastLine: `"${lastLine}"`,
        startLine: startLine,
      });

      const newLines = [
        ...lines.slice(0, finalStartLine),
        firstLine,
        ...middleLines,
        lastLine,
        ...lines.slice(finalStartLine + 1),
      ];
      console.log('Result lines:', newLines);

      // 🔍 FINAL SAFETY CHECK: Verify we didn't create duplicate lines
      if (newLines[finalStartLine] && newLines[finalStartLine + 1]) {
        const line1Trimmed = newLines[finalStartLine].trim();
        const line2Trimmed = newLines[finalStartLine + 1].trim();
        if (line1Trimmed && line2Trimmed && line1Trimmed === line2Trimmed) {
          console.error('🚨🚨🚨 CRITICAL: Duplicate lines detected in result!', {
            line1: newLines[finalStartLine],
            line2: newLines[finalStartLine + 1],
            REFUSING_TO_APPLY: true,
            RETURNING_ORIGINAL: true,
          });
          return originalContent; // Refuse to apply - return original unchanged
        }
      }

      const result = newLines.join('\n');
      const finalResult = result.replace(/\n$/, ''); // Strip only the last newline

      console.log('🎯 [FINAL SINGLE-LINE MULTI-LINE-UPDATE RESULT]:', {
        affectedLineRange: `${finalStartLine} to ${finalStartLine + updateLines.length}`,
        resultPreview: finalResult.substring(
          Math.max(0, finalResult.indexOf(firstLine) - 100),
          Math.min(finalResult.length, finalResult.indexOf(firstLine) + 500),
        ),
        firstThreeResultLines: finalResult.split('\n').slice(finalStartLine, finalStartLine + 3),
      });

      return finalResult;
    }

    lines[finalStartLine] = before + updateContent + after;
    console.log(
      'lines after single line update artifactutls',
      lines[finalStartLine],
      updateContent,
    );
    const result = lines.join('\n');

    // CRITICAL: Post-merge sanitization to fix common merge artifacts
    const sanitizedResult = _sanitizeMergeResult(result);

    console.log('🎯 [FINAL SINGLE-LINE SIMPLE-UPDATE RESULT]:', {
      affectedLine: finalStartLine,
      resultLine: sanitizedResult.split('\n')[finalStartLine],
      before: `"${before}"`,
      updateContent: `"${updateContent}"`,
      after: `"${after}"`,
      combined: `"${before + updateContent + after}"`,
    });

    return sanitizedResult;
  } else {
    // Multi-line selection: replace partial start/end lines and all lines in between
    // NOTE: Using 'let' instead of 'const' because these may be recalculated if coordinates are corrected

    // 🚨 LOG WHAT THE LLM PROVIDED BEFORE ANY PROCESSING
    console.log('🔴🔴🔴 [MULTI-LINE MERGE ENTRY] LLM provided coordinates:', {
      startLine: finalStartLine,
      endLine: finalEndLine,
      startColumn: finalStartColumn,
      endColumn: finalEndColumn,
      originalTextFromLLM: cachedSelection?.originalText || 'NONE',
      originalTextLength: cachedSelection?.originalText?.length || 0,
      originalTextPreview: cachedSelection?.originalText?.substring(0, 300) || 'NONE',
      updateContentPreview: updateContent.substring(0, 200),
      CRITICAL_QUESTION: 'Does originalText include the COMPLETE opening tag?',
    });

    // 🔍 SHOW WHAT'S ACTUALLY AT THESE COORDINATES
    const lineAtStart = lines[finalStartLine] || '';
    const textAtCoordinates =
      finalStartLine === finalEndLine
        ? lineAtStart.slice(finalStartColumn, finalEndColumn)
        : (() => {
            const firstPart = lineAtStart.slice(finalStartColumn);
            const lastPart = lines[finalEndLine]?.slice(0, finalEndColumn) || '';
            const middleParts = lines.slice(finalStartLine + 1, finalEndLine);
            return [firstPart, ...middleParts, lastPart].join('\n');
          })();

    console.log('🔍🔍🔍 [COORDINATE EXTRACTION] What text exists at these coordinates:', {
      fullLine: lineAtStart,
      beforeColumn: lineAtStart.slice(0, finalStartColumn),
      extractedText: textAtCoordinates,
      afterColumn:
        finalStartLine === finalEndLine ? lineAtStart.slice(finalEndColumn) : 'multi-line',
      ISSUE_CHECK: {
        beforeContainsOpeningTag: /<\w+/.test(lineAtStart.slice(0, finalStartColumn)),
        extractedStartsWith: textAtCoordinates.substring(0, 20),
        expectedStartsWith: cachedSelection?.originalText?.substring(0, 20) || 'N/A',
        MISMATCH:
          textAtCoordinates.substring(0, 20) !==
          (cachedSelection?.originalText?.substring(0, 20) || ''),
      },
    });

    // 🚨 CRITICAL DECISION: Should we use column coordinates or replace FULL lines?
    // For multi-line replacements, if the selection spans most/all of each line,
    // we should treat it as a FULL LINE replacement (ignore columns)
    const firstLineLength = lines[finalStartLine]?.length || 0;
    const lastLineLength = lines[finalEndLine]?.length || 0;

    // Check if columns span most of the line (>90% or starts at 0)
    const firstLineIsFullySelected =
      finalStartColumn === 0 || finalStartColumn < firstLineLength * 0.1;
    const lastLineIsFullySelected =
      finalEndColumn >= lastLineLength * 0.9 || finalEndColumn === lastLineLength;

    const shouldReplaceFullLines = firstLineIsFullySelected && lastLineIsFullySelected;

    console.log('🔍 [MULTI-LINE DECISION] Column vs Full-Line replacement:', {
      finalStartLine,
      finalEndLine,
      finalStartColumn,
      finalEndColumn,
      firstLineLength,
      lastLineLength,
      firstLineIsFullySelected,
      lastLineIsFullySelected,
      shouldReplaceFullLines,
      decision: shouldReplaceFullLines
        ? 'REPLACE FULL LINES (ignore columns)'
        : 'USE COLUMN COORDINATES',
    });

    let beforeStart: string;
    let afterEnd: string;
    let before: string[];
    let after: string[];

    if (shouldReplaceFullLines) {
      // FULL LINE REPLACEMENT - ignore column coordinates entirely
      console.log('✅ [FULL LINE MODE] Replacing complete lines - ignoring column coordinates');
      beforeStart = ''; // No partial line at start
      afterEnd = ''; // No partial line at end
      before = lines.slice(0, finalStartLine);
      after = lines.slice(finalEndLine + 1);
    } else {
      // COLUMN-BASED REPLACEMENT - use exact coordinates
      console.log('✅ [COLUMN MODE] Using precise column coordinates for partial line replacement');
      beforeStart = lines[finalStartLine]?.slice(0, finalStartColumn) || '';
      afterEnd = lines[finalEndLine]?.slice(finalEndColumn) || '';
      before = lines.slice(0, finalStartLine);
      after = lines.slice(finalEndLine + 1);
    }

    console.log('🔥🔥🔥 [MULTI-LINE MERGE] About to REPLACE lines:', {
      finalStartLine,
      finalEndLine,
      linesToDelete: lines.slice(finalStartLine, finalEndLine + 1),
      beforeCount: before.length,
      afterCount: after.length,
      beforeStart: `"${beforeStart}"`,
      afterEnd: `"${afterEnd}"`,
      updateContentPreview: updateContent.substring(0, 200),
      CRITICAL: `Will DELETE lines ${finalStartLine}-${finalEndLine} and REPLACE with new content`,
    });

    // 🛡️ CRITICAL MULTI-LINE COORDINATE VALIDATION
    // Verify that the selected text actually exists across the specified lines
    const firstLineOriginal = lines[finalStartLine] || '';
    const lastLineOriginal = lines[finalEndLine] || '';
    let selectedFirstPart = firstLineOriginal.slice(finalStartColumn);
    let selectedLastPart = lastLineOriginal.slice(0, finalEndColumn);

    console.log('🔍 [MULTI-LINE COLUMN VALIDATION]:', {
      startLine: finalStartLine,
      endLine: finalEndLine,
      startColumn: finalStartColumn,
      endColumn: finalEndColumn,
      firstLineOriginal: firstLineOriginal,
      lastLineOriginal: lastLineOriginal,
      firstLineLength: firstLineOriginal.length,
      lastLineLength: lastLineOriginal.length,
      beforeStart: `"${beforeStart}"`,
      selectedFirstPart: `"${selectedFirstPart}"`,
      selectedLastPart: `"${selectedLastPart}"`,
      afterEnd: `"${afterEnd}"`,
      firstLineReconstruction: beforeStart + selectedFirstPart,
      lastLineReconstruction: selectedLastPart + afterEnd,
    });

    // 🔍 DETECT AND AUTO-CORRECT SUSPICIOUS COLUMN COORDINATES
    // Check if end column is suspiciously small for a multi-line replacement
    let correctedEndColumn = finalEndColumn;
    let correctedAfterEnd = afterEnd;
    let correctedSelectedLastPart = selectedLastPart;

    if (finalEndColumn > 0 && finalEndColumn < lastLineOriginal.length * 0.5) {
      // End column is less than halfway through the line - likely wrong
      const afterEndContent = afterEnd.trim();
      // Check if afterEnd contains HTML/JSX fragments that suggest wrong position
      if (
        afterEndContent.match(/^["']?[vp]>/i) ||
        afterEndContent.includes('/>') ||
        afterEndContent.includes('</')
      ) {
        console.error('🚨 [SUSPICIOUS COORDINATES DETECTED] End column is in middle of HTML tag!', {
          endColumn: finalEndColumn,
          lineLength: lastLineOriginal.length,
          lastLineOriginal: `"${lastLineOriginal}"`,
          afterEnd: `"${afterEnd}"`,
          problem: 'afterEnd contains HTML fragment - column coordinate is wrong',
          SOLUTION: 'Auto-correcting to end of line',
        });

        // AUTO-CORRECT: For multi-line element replacements, endColumn should be at end of line
        // This prevents corruption from wrong column coordinates
        correctedEndColumn = lastLineOriginal.length;
        correctedAfterEnd = '';
        correctedSelectedLastPart = lastLineOriginal;

        console.log('✅ [AUTO-CORRECTION APPLIED]:', {
          originalEndColumn: finalEndColumn,
          correctedEndColumn: correctedEndColumn,
          originalAfterEnd: `"${afterEnd}"`,
          correctedAfterEnd: `"${correctedAfterEnd}"`,
          originalSelectedLastPart: `"${selectedLastPart}"`,
          correctedSelectedLastPart: `"${correctedSelectedLastPart}"`,
        });
      }
    }

    // Use corrected values for validation and merge
    const finalAfterEnd = correctedAfterEnd;
    const finalSelectedLastPart = correctedSelectedLastPart;

    // Validate first line
    const firstLineReconstructed = beforeStart + selectedFirstPart;
    if (firstLineReconstructed !== firstLineOriginal) {
      console.error('❌ [CRITICAL ERROR] Start column coordinate is INCORRECT!', {
        firstLineOriginal: `"${firstLineOriginal}"`,
        firstLineLength: firstLineOriginal.length,
        startColumn: finalStartColumn,
        beforeStart: `"${beforeStart}"`,
        beforeStartLength: beforeStart.length,
        selectedFirstPart: `"${selectedFirstPart}"`,
        selectedFirstPartLength: selectedFirstPart.length,
        reconstructed: `"${firstLineReconstructed}"`,
        reconstructedLength: firstLineReconstructed.length,
        problem: 'beforeStart + selected does not equal original first line',
        REFUSING: 'Cannot safely merge with wrong column coordinates',
      });
      return originalContent;
    }

    // Validate last line with CORRECTED values (CRITICAL FIX!)
    const lastLineReconstructed = finalSelectedLastPart + finalAfterEnd;
    if (lastLineReconstructed !== lastLineOriginal) {
      console.error('❌ [CRITICAL ERROR] End column coordinate is INCORRECT (after correction)!', {
        lastLineOriginal: `"${lastLineOriginal}"`,
        lastLineLength: lastLineOriginal.length,
        endColumn: finalEndColumn,
        correctedEndColumn: correctedEndColumn,
        wasAutoCorrected: correctedEndColumn !== finalEndColumn,
        selectedLastPart:
          `"${finalSelectedLastPart}"` +
          (finalSelectedLastPart !== selectedLastPart ? ' (corrected)' : ''),
        selectedLastPartLength: finalSelectedLastPart.length,
        afterEnd: `"${finalAfterEnd}"` + (finalAfterEnd !== afterEnd ? ' (corrected)' : ''),
        afterEndLength: finalAfterEnd.length,
        reconstructed: `"${lastLineReconstructed}"`,
        reconstructedLength: lastLineReconstructed.length,
        problem:
          'selected + afterEnd does not equal original last line (even after auto-correction)',
        REFUSING: 'Cannot safely merge with wrong column coordinates',
      });

      return originalContent;
    }

    console.log('✅ [MULTI-LINE COLUMN VALIDATION PASSED] Coordinates are correct');

    // 🚨 CRITICAL PRE-MERGE VALIDATION: Verify extracted text matches originalText
    // Even if column validation passed, we need to ensure we're capturing the COMPLETE originalText
    if (cachedSelection?.originalText) {
      let extractedAtCoordinates = '';

      if (finalStartLine === finalEndLine) {
        extractedAtCoordinates =
          lines[finalStartLine]?.slice(finalStartColumn, finalEndColumn) || '';
      } else {
        const firstPart = lines[finalStartLine]?.slice(finalStartColumn) || '';
        const lastPart = lines[finalEndLine]?.slice(0, finalEndColumn) || '';
        const middleParts = lines.slice(finalStartLine + 1, finalEndLine);
        extractedAtCoordinates = [firstPart, ...middleParts, lastPart].join('\n');
      }

      // Normalize for comparison
      const normalizeText = (text: string) =>
        text
          .split('\n')
          .map((l) => l.trimEnd())
          .join('\n');
      const normalizedExtracted = normalizeText(extractedAtCoordinates);
      const normalizedOriginal = normalizeText(cachedSelection.originalText);

      if (normalizedExtracted !== normalizedOriginal) {
        console.error(
          '🚨 [PRE-MERGE CRITICAL] Extracted text does NOT match complete originalText!',
          {
            extractedLength: extractedAtCoordinates.length,
            expectedLength: cachedSelection.originalText.length,
            extractedFirstLine: extractedAtCoordinates.split('\n')[0],
            expectedFirstLine: cachedSelection.originalText.split('\n')[0],
            extractedPreview: extractedAtCoordinates.substring(0, 200),
            expectedPreview: cachedSelection.originalText.substring(0, 200),
            PROBLEM: 'Coordinates are INCOMPLETE - missing beginning or end of element',
            FIX: 'Searching entire document for COMPLETE originalText',
          },
        );

        // FORCE FULL DOCUMENT SEARCH for complete originalText
        const fullTextIndex = originalContent.indexOf(cachedSelection.originalText);

        if (fullTextIndex !== -1) {
          // Found complete text! Recalculate coordinates
          const textBefore = originalContent.substring(0, fullTextIndex);
          const newStartLine = textBefore.split('\n').length - 1;
          const lineStartIndex = textBefore.lastIndexOf('\n') + 1;
          const newStartColumn = fullTextIndex - lineStartIndex;

          const originalTextLines = cachedSelection.originalText.split('\n');
          const newEndLine = newStartLine + originalTextLines.length - 1;
          const newEndColumn =
            originalTextLines.length === 1
              ? newStartColumn + cachedSelection.originalText.length
              : originalTextLines[originalTextLines.length - 1].length;

          console.log(
            '✅ [PRE-MERGE FIX] Found COMPLETE originalText - using corrected coordinates:',
            {
              oldCoords: {
                startLine: finalStartLine,
                endLine: finalEndLine,
                startColumn: finalStartColumn,
                endColumn: finalEndColumn,
              },
              newCoords: {
                startLine: newStartLine,
                endLine: newEndLine,
                startColumn: newStartColumn,
                endColumn: newEndColumn,
              },
              lineDiff: newStartLine - finalStartLine,
              columnDiff: newStartColumn - finalStartColumn,
            },
          );

          // Update cachedSelection with correct coordinates
          cachedSelection = {
            ...cachedSelection,
            startLine: newStartLine,
            endLine: newEndLine,
            startColumn: newStartColumn,
            endColumn: newEndColumn,
          };

          // 🚨 CRITICAL: Re-extract before/after arrays using corrected coordinates
          // The variables above were created with stale coordinates, we MUST recalculate
          console.log(
            '🔄 [PRE-MERGE] Recalculating before/after arrays with corrected coordinates',
          );

          // Update all the coordinate variables to match corrected values
          finalStartLine = newStartLine;
          finalEndLine = newEndLine;
          finalStartColumn = newStartColumn;
          finalEndColumn = newEndColumn;
          correctedEndColumn = newEndColumn;

          // Recalculate beforeStart, afterEnd, before, and after using corrected coordinates
          beforeStart = lines[finalStartLine]?.slice(0, finalStartColumn) || '';
          const newAfterEnd = lines[finalEndLine]?.slice(finalEndColumn) || '';
          before = lines.slice(0, finalStartLine);
          after = lines.slice(finalEndLine + 1);

          // Update the corrected values
          afterEnd = newAfterEnd;
          correctedAfterEnd = newAfterEnd;
          selectedFirstPart = lines[finalStartLine]?.slice(finalStartColumn) || '';
          selectedLastPart = lines[finalEndLine]?.slice(0, finalEndColumn) || '';
          correctedSelectedLastPart = selectedLastPart;

          console.log('✅ [PRE-MERGE] Arrays recalculated with corrected coordinates:', {
            newBeforeStart: `"${beforeStart}"`,
            newAfterEnd: `"${afterEnd}"`,
            newBeforeCount: before.length,
            newAfterCount: after.length,
          });
        } else {
          console.error('❌ [PRE-MERGE FATAL] originalText NOT FOUND anywhere in document!', {
            originalText: cachedSelection.originalText.substring(0, 300),
            REFUSING: 'Cannot proceed - text does not exist in artifact',
          });
          return originalContent;
        }
      } else {
        console.log('✅ [PRE-MERGE VALIDATION] Extracted text MATCHES complete originalText');
      }
    }

    // 🛡️ SAFETY CHECK: Verify we're not accidentally deleting important closing tags
    // Check what we're about to DELETE (the selected text between coordinates)
    // Use finalStartLine/finalEndLine which may have been corrected above
    const selectedTextForDeletion =
      finalStartLine === finalEndLine
        ? lines[finalStartLine]?.slice(finalStartColumn, correctedEndColumn) || ''
        : (() => {
            const firstPart = lines[finalStartLine]?.slice(finalStartColumn) || '';
            const lastPart = lines[finalEndLine]?.slice(0, correctedEndColumn) || '';
            const middleParts = lines.slice(finalStartLine + 1, finalEndLine);
            return [firstPart, ...middleParts, lastPart].join('\n');
          })();

    // Check if we're deleting important closing tags that might be unrelated to the update
    const closingTagsInDeleted = selectedTextForDeletion.match(/<\/[\w-]+>/g) || [];
    const closingTagsInUpdate = updateContent.match(/<\/[\w-]+>/g) || [];

    // Check for critical closing brackets/tags: </select>, </div>, </button>, etc.
    const criticalClosingTags = ['</select>', '</form>', '</table>', '</tbody>', '</thead>'];
    const deletingCriticalTags = closingTagsInDeleted.filter((tag) =>
      criticalClosingTags.includes(tag.toLowerCase()),
    );

    if (deletingCriticalTags.length > 0 && closingTagsInUpdate.length === 0) {
      console.error(
        '🚨 [SAFETY WARNING] About to delete critical closing tags that are NOT in update!',
        {
          deletingTags: deletingCriticalTags,
          selectedTextForDeletion: selectedTextForDeletion.substring(0, 200),
          updateContent: updateContent.substring(0, 200),
          problem: 'Update does not include closing tags that will be deleted',
          WARNING: 'This might break the HTML structure!',
          COORDINATES: {
            startLine: finalStartLine,
            endLine: finalEndLine,
            startColumn: finalStartColumn,
            endColumn: finalEndColumn,
          },
        },
      );

      // Additional check: Are these tags actually part of what should be replaced?
      // If originalText doesn't include these tags, we might be deleting too much
      if (
        cachedSelection?.originalText &&
        !cachedSelection.originalText.includes(deletingCriticalTags[0])
      ) {
        console.error('❌ [CRITICAL ERROR] Coordinates include closing tags NOT in originalText!', {
          originalText: cachedSelection.originalText.substring(0, 200),
          missingTags: deletingCriticalTags,
          problem: 'Selection coordinates extend beyond what LLM specified as originalText',
          REFUSING: 'Cannot safely delete unrelated closing tags',
          SOLUTION: 'Adjust endColumn to not include these tags, or return original content',
        });

        // REFUSE the update - coordinates are wrong and would delete unrelated content
        return originalContent;
      }
    }

    // Check for bracket mismatches that might indicate wrong coordinates
    const openingTagsInDeleted = selectedTextForDeletion.match(/<[\w-]+[^/>]*>/g) || [];
    const openingTagsInUpdate = updateContent.match(/<[\w-]+[^/>]*>/g) || [];

    console.log('🔍 [TAG BALANCE CHECK]:', {
      deletingOpeningTags: openingTagsInDeleted.length,
      deletingClosingTags: closingTagsInDeleted.length,
      updateOpeningTags: openingTagsInUpdate.length,
      updateClosingTags: closingTagsInUpdate.length,
      tagBalance: {
        deleted: closingTagsInDeleted.length - openingTagsInDeleted.length,
        update: closingTagsInUpdate.length - openingTagsInUpdate.length,
      },
    });

    console.log('🔧 [MULTI-LINE UPDATE]:', {
      startLine: finalStartLine,
      startColumn: finalStartColumn,
      endColumn: correctedEndColumn,
      beforeStart: `"${beforeStart}"`,
      afterEnd: `"${finalAfterEnd}"`,
      originalAfterEnd: afterEnd !== finalAfterEnd ? `"${afterEnd}"` : '(same)',
      wasAutoCorrected: afterEnd !== finalAfterEnd,
      updateLinesCount: updateLines.length,
      updateContentPreview: updateContent.substring(0, 200),
      originalLineAtStart: lines[finalStartLine],
      originalLineAtEnd: lines[finalEndLine],
      linesBeforeSelection: before.length,
      linesAfterSelection: after.length,
    });

    console.log('📋 [MULTI-LINE UPDATE] Original lines being replaced:', {
      lineRange: `${finalStartLine}-${finalEndLine}`,
      linesToReplace: lines.slice(finalStartLine, finalEndLine + 1),
    });

    // CRITICAL: Check if start/end are at line boundaries (full line selection)
    // If startColumn is 0 and endColumn is at end of line, don't add prefix/suffix
    const isFullLineSelection =
      finalStartColumn === 0 &&
      (finalAfterEnd.trim() === '' || correctedEndColumn === (lines[finalEndLine]?.length || 0));

    console.log('🔍 [applyPartialUpdate] Selection type:', {
      isFullLineSelection,
      startColumnIsZero: finalStartColumn === 0,
      afterEndIsEmpty: finalAfterEnd.trim() === '',
      endColumnAtLineEnd: correctedEndColumn === (lines[finalEndLine]?.length || 0),
    });

    // 🔍 REACT SAFETY CHECK FOR MULTI-LINE: Detect duplicate/nested code patterns
    // This happens when beforeStart is just indentation but the update includes the full line
    let effectiveBeforeStart = beforeStart;
    if (beforeStart.trim() === '' && updateLines.length > 0) {
      const firstUpdateLineTrimmed = updateLines[0].trim();
      const originalFirstLineTrimmed = lines[finalStartLine]?.trim() || '';

      console.log('🔍 [MULTI-LINE SAFETY CHECK]:', {
        beforeStartLength: beforeStart.length,
        beforeStartValue: `"${beforeStart}"`,
        originalFirstLine: `"${lines[finalStartLine]}"`,
        originalFirstLineTrimmed: `"${originalFirstLineTrimmed}"`,
        firstUpdateLine: `"${updateLines[0]}"`,
        firstUpdateLineTrimmed: `"${firstUpdateLineTrimmed}"`,
        first20Original: originalFirstLineTrimmed.substring(0, 20),
        first20Update: firstUpdateLineTrimmed.substring(0, 20),
        doTheyMatch:
          firstUpdateLineTrimmed.substring(0, 20) === originalFirstLineTrimmed.substring(0, 20),
      });

      // Check if the first update line matches the beginning of the original line
      if (
        originalFirstLineTrimmed.length > 10 &&
        firstUpdateLineTrimmed.length > 10 &&
        firstUpdateLineTrimmed.substring(0, 20) === originalFirstLineTrimmed.substring(0, 20)
      ) {
        console.error('🚨 MULTI-LINE DUPLICATE DETECTED!', {
          beforeStart: `"${beforeStart}" (indentation only)`,
          originalLine: `"${originalFirstLineTrimmed}"`,
          firstUpdateLine: `"${firstUpdateLineTrimmed}"`,
          problem: 'Update includes full line with indentation, but beforeStart adds more',
          FIXING: 'Clearing beforeStart to prevent duplication',
        });
        effectiveBeforeStart = '';
      }
    }

    let mergedUpdateLines: string[] = [];

    if (isFullLineSelection) {
      // Full line selection - just use the update content as-is
      console.log('✅ Full line selection detected - using update content directly');
      mergedUpdateLines = updateLines;
    } else if (updateLines.length === 1) {
      // Single update line replaces the whole region - add prefix and suffix
      console.log('✅ Single-line replacement in multi-line selection');
      // CRITICAL FIX: Do NOT trim() - it removes important whitespace and corrupts content!
      mergedUpdateLines = [effectiveBeforeStart + updateLines[0] + finalAfterEnd];
    } else {
      // More than one line: first line gets prefix, last gets suffix, middle lines as-is
      // CRITICAL: ALWAYS add prefix and suffix, even if they're whitespace
      // Whitespace matters for indentation! Only skip if they're empty strings.
      // CRITICAL FIX: Do NOT trim() - it removes important whitespace and corrupts content!
      const firstLine = effectiveBeforeStart + updateLines[0];
      const lastLine = updateLines[updateLines.length - 1] + finalAfterEnd;

      mergedUpdateLines = [firstLine, ...updateLines.slice(1, -1), lastLine];

      console.log('✅ Multi-line merge complete:', {
        updateLinesCount: updateLines.length,
        beforeStart: `"${beforeStart}"`,
        effectiveBeforeStart: `"${effectiveBeforeStart}"`,
        afterEnd: `"${finalAfterEnd}"`,
        originalAfterEnd: afterEnd !== finalAfterEnd ? `"${afterEnd}"` : '(same)',
        wasAutoCorrected: afterEnd !== finalAfterEnd,
        firstLine: `"${firstLine}"`,
        middleLinesCount: updateLines.slice(1, -1).length,
        lastLine: `"${lastLine}"`,
        totalMergedLines: mergedUpdateLines.length,
        mergedUpdateLinesPreview: mergedUpdateLines.slice(0, 3),
      });
    }

    // 🛡️ CRITICAL: Ensure proper line breaks between merged content and remaining lines
    // The join('\n') operation should add newlines between ALL array elements
    const finalMergedUpdateLines = [...mergedUpdateLines];

    console.log('🔧 [LINE BREAK VERIFICATION]:', {
      beforeCount: before.length,
      mergedUpdateLinesCount: mergedUpdateLines.length,
      afterCount: after.length,
      lastBeforeLine: before.length > 0 ? `"${before[before.length - 1]}"` : '(empty)',
      firstMergedLine: mergedUpdateLines.length > 0 ? `"${mergedUpdateLines[0]}"` : '(empty)',
      lastMergedLine:
        mergedUpdateLines.length > 0
          ? `"${mergedUpdateLines[mergedUpdateLines.length - 1]}"`
          : '(empty)',
      firstAfterLine: after.length > 0 ? `"${after[0]}"` : '(empty)',
      finalAfterEndValue: `"${finalAfterEnd}"`,
    });

    // Verify that join('\n') will add proper newlines
    // Between arrays: [...before, ...merged, ...after] means:
    // - before[last] + '\n' + merged[0]
    // - merged[last] + '\n' + after[0]
    if (mergedUpdateLines.length > 0 && after.length > 0) {
      const lastMergedLine = mergedUpdateLines[mergedUpdateLines.length - 1];
      const firstAfterLine = after[0];

      if (lastMergedLine !== undefined && firstAfterLine !== undefined) {
        console.log('✅ [LINE BREAK ASSURED]: join("\\n") will add newline between:', {
          lastMergedLine: `"${lastMergedLine}"`,
          firstAfterLine: `"${firstAfterLine}"`,
          resultWillBe: `"${lastMergedLine}\\n${firstAfterLine}"`,
        });
      }
    }

    if (before.length > 0 && mergedUpdateLines.length > 0) {
      const lastBeforeLine = before[before.length - 1];
      const firstMergedLine = mergedUpdateLines[0];

      if (lastBeforeLine !== undefined && firstMergedLine !== undefined) {
        console.log('✅ [LINE BREAK ASSURED]: join("\\n") will add newline between:', {
          lastBeforeLine: `"${lastBeforeLine}"`,
          firstMergedLine: `"${firstMergedLine}"`,
          resultWillBe: `"${lastBeforeLine}\\n${firstMergedLine}"`,
        });
      }
    }

    const mergedContent = [...before, ...finalMergedUpdateLines, ...after].join('\n');

    console.log('🔥🔥🔥 [FINAL ARRAY MERGE]:', {
      beforeLinesCount: before.length,
      beforeLastLine: before.length > 0 ? before[before.length - 1] : '(empty)',
      finalMergedUpdateLinesCount: finalMergedUpdateLines.length,
      finalMergedUpdateLines: finalMergedUpdateLines,
      afterLinesCount: after.length,
      afterFirstLine: after.length > 0 ? after[0] : '(empty)',
      CRITICAL: `Deleted lines ${finalStartLine}-${finalEndLine}, replaced with ${finalMergedUpdateLines.length} new lines`,
      resultLineCount: mergedContent.split('\n').length,
      originalLineCount: lines.length,
      lineDifference: mergedContent.split('\n').length - lines.length,
    });

    // 🔍 FINAL SAFETY CHECK: Verify we didn't create duplicate consecutive lines
    const mergedLines = mergedContent.split('\n');
    for (let i = 0; i < mergedLines.length - 1; i++) {
      const line1Trimmed = mergedLines[i].trim();
      const line2Trimmed = mergedLines[i + 1].trim();
      if (
        line1Trimmed &&
        line2Trimmed &&
        line1Trimmed.length > 10 &&
        line1Trimmed === line2Trimmed
      ) {
        console.error(
          '🚨🚨🚨 CRITICAL: Duplicate consecutive lines detected in multi-line merge!',
          {
            lineNumber: i,
            line1: mergedLines[i],
            line2: mergedLines[i + 1],
            REFUSING_TO_APPLY: true,
            RETURNING_ORIGINAL: true,
          },
        );
        return originalContent; // Refuse to apply - return original unchanged
      }
    }

    console.log('🎯 [FINAL MERGE RESULT]:', {
      beforeLinesCount: before.length,
      mergedUpdateLinesCount: mergedUpdateLines.length,
      afterLinesCount: after.length,
      originalLineCount: lines.length,
      mergedLineCount: mergedContent.split('\n').length,
      mergedPreview: mergedContent.substring(0, 500),
    });

    console.log('📍 [FINAL MERGE BREAKDOWN]:', {
      beforeLines: before.slice(0, 3),
      mergedUpdateLines: mergedUpdateLines,
      afterLines: after.slice(0, 3),
      finalResultPreview: mergedContent.split('\n').slice(0, 10),
    });

    console.log('🎯 [FINAL MULTI-LINE RESULT]:', {
      affectedLineRange: `${finalStartLine} to ${finalEndLine}`,
      newLineCount: mergedUpdateLines.length,
      linesAround: mergedContent
        .split('\n')
        .slice(Math.max(0, finalStartLine - 2), finalStartLine + mergedUpdateLines.length + 2),
    });

    return mergedContent;
  }
}

export function applyAllPartialUpdates(
  originalContent: string,
  artifacts: Record<string, any> | null,
  targetArtifactId?: string,
  isStreaming?: boolean,
  conversationId?: string | null,
) {
  // CRITICAL: Capture the call stack to identify WHERE this is being called from
  const callStack = new Error().stack;
  const callSite = callStack?.split('\n')[2]?.trim() || 'UNKNOWN';

  console.log(
    '🚀🚀🚀 [applyAllPartialUpdates] ==================== ENTRY POINT ====================',
  );
  console.log('🚀🚀🚀 [applyAllPartialUpdates] CALLED FROM:', callSite);
  console.log('🚀🚀🚀 [applyAllPartialUpdates] PARAMETERS:', {
    originalContentIsNull: originalContent === null,
    originalContentIsUndefined: originalContent === undefined,
    originalContentIsEmpty: originalContent === '',
    originalContentType: typeof originalContent,
    originalContentLength: originalContent?.length || 0,
    originalContentPreview: originalContent?.substring(0, 150) || 'EMPTY/NULL',
    artifactsCount: artifacts ? Object.keys(artifacts).length : 0,
    targetArtifactId,
    isStreaming,
    allArtifactIds: artifacts ? Object.keys(artifacts) : [],
    HAS_DUPLICATION: originalContent
      ? (originalContent.match(/<!DOCTYPE/gi) || []).length > 1 ||
        (originalContent.match(/<html/gi) || []).length > 1
      : false,
    doctypeCount: originalContent ? (originalContent.match(/<!DOCTYPE/gi) || []).length : 0,
    htmlCount: originalContent ? (originalContent.match(/<html/gi) || []).length : 0,
  });
  if (!artifacts) {
    console.warn('⚠️ [applyAllPartialUpdates] No artifacts provided, returning original content');
    return originalContent;
  }

  const targetArtifact = targetArtifactId ? artifacts[targetArtifactId] : null;
  const targetTime = targetArtifact?.lastUpdateTime || Infinity;

  console.log('🎯 [applyAllPartialUpdates] Target artifact info:', {
    targetArtifactId,
    targetArtifactFound: !!targetArtifact,
    targetIdentifier: targetArtifact?.identifier,
    targetIsUpdate: targetArtifact?.isUpdate,
    targetTime,
    targetContentLength: targetArtifact?.content?.length || 0,
  });

  // CRITICAL: Check if originalContent is already duplicated (from cache)
  // If so, find the BASE artifact (non-update) and use its content instead
  const contentHasDuplication = (content: string): boolean => {
    const doctypeMatches = (content.match(/<!DOCTYPE/gi) || []).length;
    const htmlMatches = (content.match(/<html/gi) || []).length;
    const titleMatches = (content.match(/<title>/gi) || []).length;
    return doctypeMatches > 1 || htmlMatches > 1 || titleMatches > 3;
  };

  let mergedContent = originalContent;

  // If the originalContent is already duplicated, find the base artifact
  if (contentHasDuplication(originalContent)) {
    console.warn('🚨 [applyAllPartialUpdates] DUPLICATION DETECTED in originalContent!', {
      doctypeCount: (originalContent.match(/<!DOCTYPE/gi) || []).length,
      htmlCount: (originalContent.match(/<html/gi) || []).length,
      titleCount: (originalContent.match(/<title>/gi) || []).length,
      action: 'Looking for base artifact content',
    });

    // Find the base (non-update) artifact with the same identifier
    // The identifier is SHARED between base and updates - don't split it
    const targetBaseIdentifier = targetArtifact?.identifier;

    const baseArtifact = Object.values(artifacts).find(
      (a: any) => !a.isUpdate && a.identifier === targetBaseIdentifier,
    );

    if (baseArtifact && baseArtifact.content && !contentHasDuplication(baseArtifact.content)) {
      console.log('✅ [applyAllPartialUpdates] Found clean base artifact:', {
        baseArtifactId: baseArtifact.id,
        baseIdentifier: baseArtifact.identifier,
        contentLength: baseArtifact.content.length,
      });
      mergedContent = baseArtifact.content;
    } else {
      console.error('❌ [applyAllPartialUpdates] Could not find clean base artifact!');
      // Return a safe fallback - empty or minimal content
      // This prevents the duplication from propagating
      return ''; // Or return some minimal safe content
    }
  }
  // Don't try to split it - just use it directly
  const targetBaseIdentifier = targetArtifact?.identifier;
  console.log('artifacts', artifacts);

  // If viewing BASE artifact (not an update), targetIndex = -1 (no updates applied)
  // If viewing UPDATE artifact, targetIndex = that update's index (apply updates 0 through targetIndex)
  const targetIndex = targetArtifact?.isUpdate
    ? (targetArtifact.index ??
      parseInt(targetArtifact.id?.match(/_update(\d+)_/)?.[1] || '999', 10))
    : -1; // If no target or target is base, DON'T apply any updates (show base only)

  const updateArtifacts = Object.values(artifacts)
    .filter((a: any) => {
      // CRITICAL: Only process artifacts that are marked as updates
      const _isUpdate = a && a.isUpdate === true;
      const _isWithinTimeRange =
        !targetArtifactId || (a.lastUpdateTime && a.lastUpdateTime <= targetTime);
      const _isSameBase = !targetBaseIdentifier || a?.identifier === targetBaseIdentifier;
      const indexMatch = a.id?.match(/_update(\d+)_/);
      const artifactIndex = a.index ?? (indexMatch ? parseInt(indexMatch[1], 10) : -1);
      const _isWithinIndexRange = artifactIndex === -1 || artifactIndex <= targetIndex;

      return _isUpdate && _isWithinTimeRange && _isSameBase && _isWithinIndexRange;
    })
    .sort((a: any, b: any) => {
      // Sort by lastUpdateTime first, then by index as fallback
      const timeA = a.lastUpdateTime || 0;
      const timeB = b.lastUpdateTime || 0;

      // Extract index from ID and artifact.index
      const indexA = a.index ?? parseInt(a.id?.match(/_update(\d+)_/)?.[1] || '0', 10);
      const indexB = b.index ?? parseInt(b.id?.match(/_update(\d+)_/)?.[1] || '0', 10);

      console.log('🔢 [SORT COMPARISON]:', {
        aId: a.id,
        bId: b.id,
        timeA,
        timeB,
        indexA,
        indexB,
        willSortBy: timeA !== timeB ? 'TIME' : 'INDEX',
        sortResult: timeA !== timeB ? timeA - timeB : indexA - indexB,
      });

      if (timeA !== timeB) {
        return timeA - timeB; // ASCENDING: earlier updates first
      }

      // If times are equal, sort by index
      return indexA - indexB; // ASCENDING: lower index first
    });

  console.log('📋 [applyAllPartialUpdates] Final update artifacts list:', {
    total: updateArtifacts.length,
    updates: updateArtifacts.map((a, idx) => ({
      order: idx,
      id: a.id,
      identifier: a.identifier,
      index: a.index,
      lastUpdateTime: a.lastUpdateTime,
      extractedIndex: parseInt(a.id?.match(/_update(\d+)_/)?.[1] || '0', 10),
      contentPreview: a.content?.substring(0, 50),
      messageId: a.messageId,
    })),
    sortedOrder: updateArtifacts.map((a) => a.id),
  });

  console.log('updateArtifacts', updateArtifacts);

  // CRITICAL: If no update artifacts were found, return the original content
  if (updateArtifacts.length === 0) {
    console.warn('⚠️ [applyAllPartialUpdates] NO UPDATE ARTIFACTS FOUND!', {
      originalContentLength: mergedContent.length,
      targetArtifactId,
      targetBaseIdentifier,
      allArtifactIds: Object.keys(artifacts),
      allArtifacts: Object.values(artifacts).map((a) => ({
        id: a.id,
        identifier: a.identifier,
        isUpdate: a.isUpdate,
        hasContent: !!a.content,
      })),
    });
    return mergedContent; // Return original content if no updates to apply
  }

  let count = 0;
  console.log('🔄 [applyAllPartialUpdates] Starting sequential update application:', {
    totalUpdates: updateArtifacts.length,
    updateOrder: updateArtifacts.map(
      (u, i) => `${i}: ${u.id} (index=${u.index}, time=${u.lastUpdateTime})`,
    ),
  });
  console.log('updateArtifacts', updateArtifacts);

  // DEBUGGING: Dump ALL selection contexts from cache
  console.log('🔍🔍🔍 [applyAllPartialUpdates] SELECTION CACHE DUMP:');
  console.log('═'.repeat(80));
  const _allSelections = Array.from(artifactCache._selectionCache.entries());
  updateArtifacts.forEach((update, idx) => {
    const selection = artifactCache.getSelection(update.id);
    console.log(`\n📍 Update ${idx} (${update.id}):`);
    console.log(`   Has Selection: ${!!selection}`);
    if (selection) {
      console.log(`   Start Line: ${selection.startLine}`);
      console.log(`   End Line: ${selection.endLine}`);
      console.log(`   Start Column: ${selection.startColumn}`);
      console.log(`   End Column: ${selection.endColumn}`);
      console.log(`   Original Text: "${selection.originalText?.substring(0, 100)}..."`);
      console.log(`   Updated Text: "${selection.updatedText?.substring(0, 100)}..."`);
    } else {
      console.log(`   ⚠️ NO SELECTION CONTEXT - THIS UPDATE WILL FAIL!`);
    }
  });
  console.log('═'.repeat(80));

  // CRITICAL: Store the original base content for reference
  // But EACH UPDATE MUST BUILD ON THE PREVIOUS MERGED RESULT!
  // Selection coordinates are stored per-update, not relative to base
  const baseContent = mergedContent; // Store the original base content for logging

  for (const updateArtifact of updateArtifacts) {
    console.log(
      '🔄 [applyAllPartialUpdates] ========== Applying update #' + count + ' ==========',
      {
        updateNumber: count,
        totalUpdates: updateArtifacts.length,
        artifactId: updateArtifact.id,
        artifactIndex: updateArtifact.index,
        artifactTime: updateArtifact.lastUpdateTime,
        updateContentLength: updateArtifact.content?.length,
        updateContentPreview: updateArtifact.content,
        currentMergedContentLength: mergedContent.length,
        currentMergedContentPreview: mergedContent,
        baseContentLength: baseContent.length,
        isUpdate: updateArtifact.isUpdate,
      },
    );

    const newContent = applyPartialUpdate(
      mergedContent, // Build on previous updates sequentially
      updateArtifact.content, // Apply this update's content
      updateArtifact.id,
      count,
      artifacts, // Pass all artifacts for fallback selection lookup
      false, // CRITICAL FIX: DO NOT skip validation! Let the validation logic find the correct location of originalText
    );

    if (newContent !== mergedContent) {
      console.log('✅ Content changed, updating mergedContent');
      mergedContent = newContent;

      // NOTE: We do NOT clear the selection here anymore!
      // Each update artifact needs to preserve its selection context for debugging
      // and for potential re-application scenarios
      console.log('✅ Keeping selection cache for:', updateArtifact.id);

      // CRITICAL: Do NOT cache intermediate updates here!
      // Only the FINAL/TARGET update should be cached (done after loop completes)
      // Otherwise all update artifacts end up with the same final merged content
      console.log('⏸️ Skipping intermediate cache save - only final update will be cached:', {
        currentUpdateId: updateArtifact.id,
        targetArtifactId,
        isTargetUpdate: updateArtifact.id === targetArtifactId,
        willCacheAfterLoop: updateArtifact.id === targetArtifactId,
      });
    } else {
      console.log('⏭️  Content unchanged, skipping');
    }
    count++;
  }

  // Final save: only persist merged content for UPDATE artifact (not base) to avoid overwriting original.
  console.log(
    '🎯 [applyAllPartialUpdates] Final merged content length:',
    mergedContent,
    targetArtifactId,
  );
  if (targetArtifactId && mergedContent !== originalContent) {
    const targetArtifact = artifacts[targetArtifactId];
    console.log('target Artifact before saving to cache:', targetArtifact);
    if (targetArtifact && targetArtifact.isUpdate) {
      console.log('mergedContent', mergedContent);
      artifactCache.setContent(targetArtifactId, mergedContent, {
        title: targetArtifact.title,
        type: targetArtifact.type,
        identifier: targetArtifact.identifier,
        source: 'directive',
        conversationId: conversationId || undefined,
      });
      console.log(
        '💾 Saved final merged (sanitized) content to cache for UPDATE artifact:',
        targetArtifactId,
      );
    } else if (targetArtifact && !targetArtifact.isUpdate) {
      console.log(
        '🔒 NOT saving merged content to base artifact to preserve original content:',
        targetArtifactId,
      );
    } else if (isStreaming) {
      console.log('⏸️ Skipping final cache save during streaming');
    }
  } else if (isStreaming) {
    console.log('⏸️ Skipping final cache save during streaming');
  }

  // 🔍 FINAL CHANGE DETECTION: Show exactly what changed
  _logContentChanges(originalContent, mergedContent, targetArtifact?.title || 'unknown');

  return mergedContent;
}

/**
 * Helper function to detect and log the exact changes between original and merged content
 * This helps diagnose corruption issues by showing what actually changed
 */
function _logContentChanges(originalContent: string, mergedContent: string, artifactTitle: string) {
  if (originalContent === mergedContent) {
    console.log('ℹ️ [NO CHANGES] Content is identical to original');
    return;
  }

  const originalLines = originalContent.split('\n');
  const mergedLines = mergedContent.split('\n');

  const changes: Array<{
    lineNum: number;
    type: 'added' | 'removed' | 'modified';
    original?: string;
    new?: string;
  }> = [];

  // Simple diff: compare line by line
  let originalIndex = 0;
  let mergedIndex = 0;

  while (originalIndex < originalLines.length || mergedIndex < mergedLines.length) {
    const originalLine = originalLines[originalIndex];
    const mergedLine = mergedLines[mergedIndex];

    if (originalLine === mergedLine) {
      // Lines match, continue
      originalIndex++;
      mergedIndex++;
    } else if (originalIndex >= originalLines.length) {
      // Added lines at the end
      changes.push({
        lineNum: mergedIndex + 1,
        type: 'added',
        new: mergedLine,
      });
      mergedIndex++;
    } else if (mergedIndex >= mergedLines.length) {
      // Removed lines at the end
      changes.push({
        lineNum: originalIndex + 1,
        type: 'removed',
        original: originalLine,
      });
      originalIndex++;
    } else {
      // Lines differ - could be modification, addition, or removal
      // Check if the merged line appears later in original (insertion)
      const mergedLineInOriginal = originalLines.indexOf(mergedLine, originalIndex + 1);
      // Check if the original line appears later in merged (deletion)
      const originalLineInMerged = mergedLines.indexOf(originalLine, mergedIndex + 1);

      if (mergedLineInOriginal !== -1 && mergedLineInOriginal - originalIndex < 5) {
        // Original line was removed
        changes.push({
          lineNum: originalIndex + 1,
          type: 'removed',
          original: originalLine,
        });
        originalIndex++;
      } else if (originalLineInMerged !== -1 && originalLineInMerged - mergedIndex < 5) {
        // New line was added
        changes.push({
          lineNum: mergedIndex + 1,
          type: 'added',
          new: mergedLine,
        });
        mergedIndex++;
      } else {
        // Line was modified
        changes.push({
          lineNum: originalIndex + 1,
          type: 'modified',
          original: originalLine,
          new: mergedLine,
        });
        originalIndex++;
        mergedIndex++;
      }
    }

    // Safety: prevent infinite loop
    if (changes.length > 1000) {
      console.warn('⚠️ Too many changes detected, stopping diff');
      break;
    }
  }

  console.log('🔍 [CHANGE DETECTION] Summary:', {
    artifact: artifactTitle,
    originalLineCount: originalLines.length,
    mergedLineCount: mergedLines.length,
    lineDifference: mergedLines.length - originalLines.length,
    totalChanges: changes.length,
    added: changes.filter((c) => c.type === 'added').length,
    removed: changes.filter((c) => c.type === 'removed').length,
    modified: changes.filter((c) => c.type === 'modified').length,
  });

  if (changes.length > 0 && changes.length <= 20) {
    console.log(
      '📝 [DETAILED CHANGES]:',
      changes
        .map((c) => {
          if (c.type === 'added') {
            return `  Line ${c.lineNum}: + "${c.new}"`;
          } else if (c.type === 'removed') {
            return `  Line ${c.lineNum}: - "${c.original}"`;
          } else {
            return `  Line ${c.lineNum}: ≠ "${c.original}" → "${c.new}"`;
          }
        })
        .join('\n'),
    );
  } else if (changes.length > 20) {
    console.log(
      '📝 [FIRST 10 CHANGES]:',
      changes
        .slice(0, 10)
        .map((c) => {
          if (c.type === 'added') {
            return `  Line ${c.lineNum}: + "${c.new?.substring(0, 80)}"`;
          } else if (c.type === 'removed') {
            return `  Line ${c.lineNum}: - "${c.original?.substring(0, 80)}"`;
          } else {
            return `  Line ${c.lineNum}: ≠ "${c.original?.substring(0, 40)}" → "${c.new?.substring(0, 40)}"`;
          }
        })
        .join('\n'),
    );
    console.log(`  ... and ${changes.length - 10} more changes`);
  }
}
