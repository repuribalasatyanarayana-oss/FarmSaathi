import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  en: {
    translation: {
      title: 'FarmSaathi',
      subtitle: 'Your Intelligent Farming Companion',
      navAssistant: 'Farming Assistant',
      navSavedCases: 'Saved Cases',
      navStatus: 'System Status',
      themeToggleToDark: 'Dark theme',
      themeToggleToLight: 'Light theme',
      heroRegionTag: 'Andhra Pradesh & Telangana · Weather, Crops & Case Memory',
      heroTitle: 'Better decisions for healthier fields.',
      heroDescription:
        'Practical farming guidance, local weather insights and trusted agricultural knowledge — together in one place.',
      heroPrimaryCta: 'Ask FarmSaathi',
      heroSecondaryCta: 'View Saved Cases',
      heroHighlightCrops: 'Paddy, Cotton, Chilli, Groundnut & Maize',
      heroHighlightWeather: 'Local Open-Meteo Weather Intelligence',
      heroHighlightHistory: 'Private Consent-Based Case History',
      fieldIllustrationCaption: 'Field Advisory Workspace · AP & Telangana',
      supportedCropsLabel: 'Core crops',
      statusTitle: 'System Status',
      statusSubtitle: 'Live readiness of browser session, backend service and anonymous storage.',
      frontendReady: 'Frontend ready (standalone)',
      backendChecking: 'Checking backend...',
      backendOnline: 'Backend online',
      backendOffline: 'Backend offline (frontend running independently)',
      authChecking: 'Session initializing...',
      authReady: 'Anonymous session active',
      authUnconfigured: 'Authentication not configured',
      authError: 'Session unavailable (please refresh)',
      checkHealth: 'Check Backend Health',
      languageLabel: 'Language',
      agentTitle: 'Ask FarmSaathi Assistant',
      agentDescription:
        'Ask about weather-based field decisions or crops (Paddy, Cotton, Chilli, Groundnut, Maize) in Andhra Pradesh & Telangana.',
      locationLabel: 'Location (optional, recommended in English)',
      locationPlaceholder: 'e.g., Guntur, Andhra Pradesh or Warangal, Telangana',
      locationVoiceStart: 'Speak location',
      locationListening: 'Listening for location... Speak village, town, or district.',
      locationVoiceError:
        'Could not recognize that location clearly. Please try again or edit your location.',
      locationNonLatinHint:
        'Spoken location kept as entered. You can edit it anytime; English spelling (e.g., Guntur) helps weather lookup.',
      locationNotResolvedNotice:
        'Weather lookup could not match this location name. Please edit the Location field (for example, add nearby town/district in English) and ask again.',
      questionLabel: 'Your Farming Question',
      questionPlaceholder:
        'e.g., My chilli leaves are curling in Guntur. Should I irrigate or spray today based on the weather?',
      cropPhotoLabel: 'Crop photo (optional)',
      cropPhotoHint:
        'Upload or take a clear JPEG, PNG, or WebP crop photo (auto-compressed under 300 KB).',
      choosePhoto: 'Choose photo',
      takePhoto: 'Take photo',
      capturePhoto: 'Capture photo',
      cancelCamera: 'Cancel camera',
      cameraOpening: 'Opening camera...',
      cameraLivePreviewAlt: 'Live crop camera preview',
      photoCapturedSuccess: 'Photo captured successfully.',
      cameraPermissionDeniedError:
        'Camera permission was denied. Please allow camera access or use Choose photo instead.',
      cameraUnavailableError:
        'Camera is unavailable on this device or browser. Please use Choose photo instead.',
      replacePhoto: 'Replace photo',
      removePhoto: 'Remove photo',
      processingImage: 'Compressing crop photo...',
      imagePreviewAlt: 'Selected crop photo preview',
      imageReadyStatus: 'Photo ready for analysis',
      imagePrivacyNote: 'Photos are analyzed for this question only and are never saved.',
      imageUnsupportedError: 'Unsupported image format. Please choose a JPEG, PNG, or WebP photo.',
      imageTooLargeError:
        'This photo is too large even after compression. Please select a smaller or clearer image.',
      imageReadError: 'Could not read this photo. Please try another image.',
      defaultImageQuestion:
        'Please describe visible crop symptoms in this photo and suggest safe agricultural guidance.',
      voiceInputStart: 'Speak question',
      voiceInputStop: 'Stop listening',
      voiceListening: 'Listening... Speak clearly in your chosen language.',
      voiceInputUnsupported:
        'Voice input is not supported in this browser. You can type your question.',
      voicePermissionDenied:
        'Microphone permission was denied. Please allow microphone access or type your question.',
      voiceInputError:
        'Could not capture voice input clearly. Please try again or type your question.',
      listenAdvice: 'Listen to advice',
      stopSpeaking: 'Stop audio',
      speakingAdvice: 'Reading advice aloud...',
      voiceOutputUnsupported: 'Voice playback is not supported in this browser.',
      selectVoiceLabel: 'Speech voice',
      askAgent: 'Ask FarmSaathi',
      askingAgent: 'Checking tools & thinking...',
      loadingHelperNote: 'Reviewing weather forecasts and regional agricultural extension references...',
      questionRequired: 'Please enter a farming question (at least 2 characters).',
      agentRequestTimeout: 'The request timed out. Please try again in a moment.',
      agentRequestFailed: 'Could not reach FarmSaathi backend.',
      answerTitle: 'FarmSaathi Guidance',
      safetyNotice:
        'Advisory note: Guidance here is informational only, not a definitive diagnosis or pesticide prescription. Consult your nearest Krishi Vigyan Kendra (KVK), Rythu Bharosa Kendra (AP), Rythu Vedika (Telangana), or Agriculture Officer before chemical treatments.',
      sampleQuestionsLabel: 'Try an example',
      samplePrompts: [
        {
          label: 'Chilli + Weather (Guntur)',
          location: 'Guntur, Andhra Pradesh',
          question:
            'My chilli leaves are curling in Guntur. Based on the 3-day weather, how should I manage irrigation and monitor for thrips or mites?',
        },
        {
          label: 'Paddy Water Management (Warangal)',
          location: 'Warangal, Telangana',
          question:
            'What is the recommended paddy water management and stem borer monitoring practice considering the forecast in Warangal?',
        },
        {
          label: 'Cotton & Rain (Adilabad)',
          location: 'Adilabad, Telangana',
          question:
            'Check the weather in Adilabad and advise how to prevent cotton waterlogging and monitor for pink bollworm.',
        },
      ],
      traceTitle: 'Agent Execution Trace',
      traceModel: 'Model',
      traceIterations: 'Iterations',
      tracePlan: 'Action Plan',
      traceGoal: 'Goal',
      traceExpectedTools: 'Planned tools',
      traceToolCalls: 'Tool Invocations',
      traceNoTools: 'No external tools were needed for this response.',
      traceToolInput: 'Validated Input',
      traceObservation: 'Observation',
      traceError: 'Tool Error',
      traceErrorsSummary: 'Recorded Tool Errors',
      traceFinalResponse: 'Final Response in Trace',
      saveAdviceTitle: 'Save this advice',
      saveToHistory: 'Save to my history',
      savingCase: 'Saving...',
      consentExplanation:
        'Your question, crop, location, language, and this guidance will be saved to your private farming history.',
      consentLabel: 'I consent to save this farming advice in my private history.',
      savedSuccess: 'Saved successfully to your history.',
      mySavedCases: 'My Saved Cases',
      historySubtitle: 'Your private ledger of saved field questions and crop guidance.',
      viewPreviousCases: 'View previous cases',
      hidePreviousCases: 'Hide previous cases',
      refreshCases: 'Refresh',
      deleteCase: 'Delete case',
      deletingCase: 'Deleting...',
      confirmDeletionTitle: 'Confirm deletion',
      confirmDeletionMessage: 'Confirm deletion: this saved case will be permanently removed.',
      confirmDeleteAction: 'Yes, delete case',
      cancel: 'Cancel',
      loadingCases: 'Loading cases...',
      noSavedCases: 'No saved cases yet.',
      authRequired: 'Authentication required to save or view your farming history.',
      networkError: 'Network error. Please check your connection and try again.',
      retry: 'Retry',
      caseQuestionLabel: 'Question',
      caseAnswerLabel: 'Saved Guidance',
      footerNote: 'FarmSaathi · Built for small-scale farmers in Andhra Pradesh & Telangana.',
      crops: {
        paddy: 'Paddy / Rice',
        cotton: 'Cotton',
        chilli: 'Chilli',
        groundnut: 'Groundnut',
        maize: 'Maize',
      },
    },
  },
  hi: {
    translation: {
      title: 'फार्मसाथी (FarmSaathi)',
      subtitle: 'आपका बुद्धिमान कृषि साथी',
      navAssistant: 'कृषि सहायक',
      navSavedCases: 'सहेजे गए मामले',
      navStatus: 'सिस्टम स्थिति',
      themeToggleToDark: 'गहरा थीम',
      themeToggleToLight: 'हल्का थीम',
      heroRegionTag: 'आंध्र प्रदेश और तेलंगाना · मौसम, फसलें और निजी इतिहास',
      heroTitle: 'स्वस्थ खेतों के लिए बेहतर निर्णय।',
      heroDescription:
        'व्यावहारिक खेती मार्गदर्शन, स्थानीय मौसम की जानकारी और विश्वसनीय कृषि ज्ञान — एक ही स्थान पर।',
      heroPrimaryCta: 'फार्मसाथी से पूछें',
      heroSecondaryCta: 'सहेजे गए मामले देखें',
      heroHighlightCrops: 'धान, कपास, मिर्च, मूंगफली और मक्का',
      heroHighlightWeather: 'स्थानीय मौसम पूर्वानुमान',
      heroHighlightHistory: 'सहमति-आधारित निजी केस इतिहास',
      fieldIllustrationCaption: 'कृषि सलाह कार्यक्षेत्र · आंध्र प्रदेश और तेलंगाना',
      supportedCropsLabel: 'प्रमुख फसलें',
      statusTitle: 'सिस्टम स्थिति',
      statusSubtitle: 'ब्राउज़र सत्र, बैकएंड सेवा और अनाम प्रमाणीकरण की स्थिति।',
      frontendReady: 'फ्रंटएंड तैयार है (स्वतंत्र)',
      backendChecking: 'बैकएंड की जांच हो रही है...',
      backendOnline: 'बैकएंड ऑनलाइन है',
      backendOffline: 'बैकएंड ऑफ़लाइन है (फ्रंटएंड स्वतंत्र रूप से चल रहा है)',
      authChecking: 'सत्र प्रारंभ हो रहा है...',
      authReady: 'अनाम सत्र सक्रिय है',
      authUnconfigured: 'प्रमाणीकरण कॉन्फ़िगर नहीं है',
      authError: 'सत्र उपलब्ध नहीं है (कृपया पेज रीफ़्रेश करें)',
      checkHealth: 'बैकएंड स्थिति जांचें',
      languageLabel: 'भाषा',
      agentTitle: 'फार्मसाथी सहायक से पूछें',
      agentDescription:
        'मौसम आधारित खेती के निर्णय या धान, कपास, मिर्च, मूंगफली और मक्का (आंध्र प्रदेश और तेलंगाना) से जुड़े सवाल पूछें।',
      locationLabel: 'स्थान (वैकल्पिक, अंग्रेज़ी में लिखना बेहतर है)',
      locationPlaceholder: 'जैसे: Guntur, Andhra Pradesh या Warangal, Telangana',
      locationVoiceStart: 'स्थान बोलें',
      locationListening: 'स्थान सुन रहे हैं... गाँव, शहर या जिले का नाम बोलें।',
      locationVoiceError:
        'स्थान स्पष्ट रूप से समझा नहीं जा सका। कृपया पुनः प्रयास करें या लिखकर सुधारें।',
      locationNonLatinHint:
        'बोला गया स्थान वैसे ही रखा गया है। आवश्यकता हो तो आप इसे बदल सकते हैं; मौसम खोज के लिए अंग्रेज़ी नाम (जैसे Guntur) अधिक सटीक होता है।',
      locationNotResolvedNotice:
        'मौसम सेवा इस स्थान का मिलान नहीं कर सकी। कृपया स्थान फ़ील्ड में सुधार करें (अंग्रेज़ी में नजदीकी कस्बा/जिला लिखें) और पुनः पूछें।',
      questionLabel: 'आपका खेती से जुड़ा प्रश्न',
      questionPlaceholder:
        'जैसे: वारंगल में अगले 3 दिनों के मौसम के अनुसार धान की सिंचाई कैसे करें?',
      cropPhotoLabel: 'फसल की फोटो (वैकल्पिक)',
      cropPhotoHint:
        'साफ़ JPEG, PNG या WebP फसल फोटो चुनें या खींचें (300 KB से कम में स्वतः संपीड़ित)।',
      choosePhoto: 'फोटो चुनें',
      takePhoto: 'कैमरा से फोटो लें',
      capturePhoto: 'फोटो कैप्चर करें',
      cancelCamera: 'कैमरा बंद करें',
      cameraOpening: 'कैमरा खुल रहा है...',
      cameraLivePreviewAlt: 'लाइव फसल कैमरा पूर्वावलोकन',
      photoCapturedSuccess: 'फोटो सफलतापूर्वक कैप्चर हो गई।',
      cameraPermissionDeniedError:
        'कैमरा की अनुमति नहीं मिली। कृपया अनुमति दें या "फोटो चुनें" का उपयोग करें।',
      cameraUnavailableError:
        'इस डिवाइस या ब्राउज़र पर कैमरा उपलब्ध नहीं है। कृपया "फोटो चुनें" का उपयोग करें।',
      replacePhoto: 'फोटो बदलें',
      removePhoto: 'फोटो हटाएँ',
      processingImage: 'फोटो तैयार की जा रही है...',
      imagePreviewAlt: 'चयनित फसल फोटो पूर्वावलोकन',
      imageReadyStatus: 'फोटो विश्लेषण के लिए तैयार है',
      imagePrivacyNote: 'फोटो केवल इस प्रश्न के विश्लेषण के लिए उपयोग होती है और सहेजी नहीं जाती।',
      imageUnsupportedError:
        'यह फोटो फ़ॉर्मैट समर्थित नहीं है। कृपया JPEG, PNG या WebP फोटो चुनें।',
      imageTooLargeError:
        'संपीड़न के बाद भी यह फोटो बहुत बड़ी है। कृपया छोटी फोटो चुनें।',
      imageReadError: 'यह फोटो पढ़ी नहीं जा सकी। कृपया दूसरी फोटो आज़माएँ।',
      defaultImageQuestion:
        'कृपया इस फसल फोटो में दिख रहे लक्षण बताएं और सुरक्षित कृषि सलाह दें।',
      voiceInputStart: 'बोलकर पूछें',
      voiceInputStop: 'सुनना बंद करें',
      voiceListening: 'सुन रहे हैं... कृपया अपनी चुनी भाषा में स्पष्ट बोलें।',
      voiceInputUnsupported:
        'इस ब्राउज़र में वॉइस इनपुट उपलब्ध नहीं है। आप अपना प्रश्न टाइप कर सकते हैं।',
      voicePermissionDenied:
        'माइक्रोफ़ोन की अनुमति नहीं मिली। कृपया अनुमति दें या प्रश्न टाइप करें।',
      voiceInputError:
        'आवाज़ स्पष्ट रूप से रिकॉर्ड नहीं हो सकी। कृपया पुनः प्रयास करें या टाइप करें।',
      listenAdvice: 'सलाह सुनें',
      stopSpeaking: 'आवाज़ रोकें',
      speakingAdvice: 'सलाह पढ़कर सुनाई जा रही है...',
      voiceOutputUnsupported: 'इस ब्राउज़र में आवाज़ में सुनने की सुविधा उपलब्ध नहीं है।',
      selectVoiceLabel: 'आवाज़ चुनें',
      askAgent: 'फार्मसाथी से पूछें',
      askingAgent: 'मौसम और कृषि जानकारी जांची जा रही है...',
      loadingHelperNote: 'स्थानीय मौसम पूर्वानुमान और विश्वसनीय कृषि संदर्भों की जांच की जा रही है...',
      questionRequired: 'कृपया कम से कम 2 अक्षरों का प्रश्न लिखें।',
      agentRequestTimeout: 'अनुरोध का समय समाप्त हो गया। कृपया कुछ क्षण बाद पुनः प्रयास करें।',
      agentRequestFailed: 'फार्मसाथी बैकएंड से संपर्क नहीं हो सका।',
      answerTitle: 'फार्मसाथी सलाह',
      safetyNotice:
        'सुरक्षा सूचना: यह जानकारी केवल मार्गदर्शन के लिए है, अंतिम रोग निदान या कीटनाशक पर्ची नहीं। किसी भी रासायनिक उपचार से पहले अपने नजदीकी कृषि विज्ञान केंद्र (KVK) या कृषि अधिकारी से सलाह लें।',
      sampleQuestionsLabel: 'उदाहरण आज़माएँ',
      samplePrompts: [
        {
          label: 'मिर्च + मौसम (गुंटूर)',
          location: 'Guntur, Andhra Pradesh',
          question:
            'गुंटूर में मेरी मिर्च की पत्तियां मुड़ रही हैं। अगले 3 दिनों के मौसम के आधार पर सिंचाई और थ्रिप्स/माइट्स की निगरानी कैसे करें?',
        },
        {
          label: 'धान सिंचाई (वारंगल)',
          location: 'Warangal, Telangana',
          question:
            'वारंगल के मौसम पूर्वानुमान को देखते हुए धान में पानी प्रबंधन और तना छेदक निगरानी के सुरक्षित तरीके बताएं।',
        },
        {
          label: 'मक्का + फॉल आर्मीवर्म (करीमनगर)',
          location: 'Karimnagar, Telangana',
          question:
            'करीमनगर में मक्का फसल के लिए मौसम की जांच करें और फॉल आर्मीवर्म की सुरक्षित आईपीएम निगरानी बताएं।',
        },
      ],
      traceTitle: 'एजेंट निष्पादन ट्रेस (Execution Trace)',
      traceModel: 'मॉडल',
      traceIterations: 'चक्र (Iterations)',
      tracePlan: 'कार्य योजना',
      traceGoal: 'लक्ष्य',
      traceExpectedTools: 'योजनाबद्ध टूल्स',
      traceToolCalls: 'टूल कॉल विवरण',
      traceNoTools: 'इस उत्तर के लिए किसी बाहरी टूल की आवश्यकता नहीं पड़ी।',
      traceToolInput: 'मान्य इनपुट',
      traceObservation: 'प्राप्त जानकारी (Observation)',
      traceError: 'टूल त्रुटि',
      traceErrorsSummary: 'दर्ज टूल त्रुटियाँ',
      traceFinalResponse: 'ट्रेस में अंतिम उत्तर',
      saveAdviceTitle: 'यह सलाह सहेजें',
      saveToHistory: 'मेरे इतिहास में सहेजें',
      savingCase: 'सहेजा जा रहा है...',
      consentExplanation:
        'आपका प्रश्न, फसल, स्थान, भाषा और यह सलाह आपके निजी खेती इतिहास में सहेजे जाएंगे।',
      consentLabel: 'मैं इस कृषि सलाह को अपने निजी इतिहास में सहेजने की सहमति देता/देती हूँ।',
      savedSuccess: 'आपकी सलाह सफलतापूर्वक सहेजी गई।',
      mySavedCases: 'मेरे सहेजे गए मामले',
      historySubtitle: 'आपकी सहेजी गई कृषि समस्याओं और सलाह का निजी रिकॉर्ड।',
      viewPreviousCases: 'पिछले मामले देखें',
      hidePreviousCases: 'पिछले मामले छिपाएँ',
      refreshCases: 'रीफ़्रेश करें',
      deleteCase: 'मामला हटाएँ',
      deletingCase: 'हटाया जा रहा है...',
      confirmDeletionTitle: 'हटाने की पुष्टि करें',
      confirmDeletionMessage: 'हटाने की पुष्टि करें: यह सहेजा गया मामला स्थायी रूप से हट जाएगा।',
      confirmDeleteAction: 'हाँ, हटाएँ',
      cancel: 'रद्द करें',
      loadingCases: 'मामले लोड हो रहे हैं...',
      noSavedCases: 'अभी तक कोई मामला सहेजा नहीं गया है।',
      authRequired: 'सहेजे गए मामले देखने या सहेजने के लिए प्रमाणीकरण आवश्यक है।',
      networkError: 'नेटवर्क त्रुटि। कृपया अपना कनेक्शन जांचें और पुनः प्रयास करें।',
      retry: 'पुनः प्रयास करें',
      caseQuestionLabel: 'प्रश्न',
      caseAnswerLabel: 'सहेजी गई सलाह',
      footerNote: 'फार्मसाथी · आंध्र प्रदेश और तेलंगाना के छोटे किसानों के लिए उपयोगी कृषि साथी।',
      crops: {
        paddy: 'धान / चावल',
        cotton: 'कपास',
        chilli: 'मिर्च',
        groundnut: 'मूंगफली',
        maize: 'मक्का',
      },
    },
  },
  te: {
    translation: {
      title: 'ఫార్మ్‌సాథీ (FarmSaathi)',
      subtitle: 'మీ తెలివైన వ్యవసాయ సహచరుడు',
      navAssistant: 'వ్యవసాయ సహాయకుడు',
      navSavedCases: 'సేవ్ చేసిన కేసులు',
      navStatus: 'సిస్టమ్ స్థితి',
      themeToggleToDark: 'డార్క్ థీమ్',
      themeToggleToLight: 'లైట్ థీమ్',
      heroRegionTag: 'ఆంధ్రప్రదేశ్ & తెలంగాణ · వాతావరణం, పంటలు & వ్యక్తిగత చరిత్ర',
      heroTitle: 'ఆరోగ్యకరమైన పొలాల కోసం మెరుగైన నిర్ణయాలు.',
      heroDescription:
        'ఆచరణాత్మక వ్యవసాయ మార్గదర్శకం, స్థానిక వాతావరణ సమాచారం మరియు విశ్వసనీయ వ్యవసాయ జ్ఞానం — అన్నీ ఒకే చోట.',
      heroPrimaryCta: 'ఫార్మ్‌సాథీని అడగండి',
      heroSecondaryCta: 'సేవ్ చేసిన కేసులు చూడండి',
      heroHighlightCrops: 'వరి, పత్తి, మిరప, వేరుశనగ & మొక్కజొన్న',
      heroHighlightWeather: 'స్థానిక వాతావరణ అంచనా',
      heroHighlightHistory: 'సమ్మతి ఆధారిత ప్రైవేట్ కేసు చరిత్ర',
      fieldIllustrationCaption: 'వ్యవసాయ సలహా వేదిక · ఆంధ్రప్రదేశ్ & తెలంగాణ',
      supportedCropsLabel: 'ప్రధాన పంటలు',
      statusTitle: 'సిస్టమ్ స్థితి',
      statusSubtitle: 'బ్రౌజర్ సెషన్, బ్యాక్‌ఎండ్ సేవ మరియు అనామక ప్రామాణీకరణ స్థితి.',
      frontendReady: 'ఫ్రంట్‌ఎండ్ సిద్ధంగా ఉంది (స్వతంత్రం)',
      backendChecking: 'బ్యాక్‌ఎండ్‌ని తనిఖీ చేస్తోంది...',
      backendOnline: 'బ్యాక్‌ఎండ్ ఆన్‌లైన్‌లో ఉంది',
      backendOffline: 'బ్యాక్‌ఎండ్ ఆఫ్‌లైన్‌లో ఉంది (ఫ్రంట్‌ఎండ్ స్వతంత్రంగా నడుస్తోంది)',
      authChecking: 'సెషన్ ప్రారంభమవుతోంది...',
      authReady: 'అనామక సెషన్ సక్రియంగా ఉంది',
      authUnconfigured: 'ప్రామాణీకరణ కాన్ఫిగర్ చేయబడలేదు',
      authError: 'సెషన్ అందుబాటులో లేదు (దయచేసి రీఫ్రెష్ చేయండి)',
      checkHealth: 'బ్యాక్‌ఎండ్ స్థితిని తనిఖీ చేయండి',
      languageLabel: 'భాష',
      agentTitle: 'ఫార్మ్‌సాథీ సహాయకుడిని అడగండి',
      agentDescription:
        'ఆంధ్రప్రదేశ్ మరియు తెలంగాణలో వాతావరణ ఆధారిత వ్యవసాయ నిర్ణయాలు లేదా వరి, పత్తి, మిరప, వేరుశనగ, మొక్కజొన్న పంటలపై ప్రశ్నలు అడగండి.',
      locationLabel: 'ప్రాంతం (ఐచ్ఛికం, ఇంగ్లీష్‌లో ఇవ్వడం మంచిది)',
      locationPlaceholder: 'ఉదా: Guntur, Andhra Pradesh లేదా Warangal, Telangana',
      locationVoiceStart: 'ప్రాంతం చెప్పండి',
      locationListening: 'ప్రాంతం పేరు వింటున్నాము... గ్రామం, పట్టణం లేదా జిల్లా పేరు చెప్పండి.',
      locationVoiceError:
        'ప్రాంతం సరిగ్గా గుర్తించబడలేదు. దయచేసి మళ్లీ ప్రయత్నించండి లేదా టైప్ చేసి సరిచేయండి.',
      locationNonLatinHint:
        'మీరు చెప్పిన ప్రాంతం అలాగే ఉంచబడింది. అవసరమైతే దీన్ని మార్చుకోవచ్చు; వాతావరణ శోధనకు ఇంగ్లీష్ పేరు (ఉదా: Guntur) మరింత ఖచ్చితంగా పనిచేస్తుంది.',
      locationNotResolvedNotice:
        'వాతావరణ సేవ ఈ ప్రాంతాన్ని గుర్తించలేకపోయింది. దయచేసి ప్రాంతం ఫీల్డ్‌ను సరిచేసి (దగ్గరలోని పట్టణం/జిల్లాను ఇంగ్లీష్‌లో వ్రాయండి) మళ్లీ అడగండి.',
      questionLabel: 'మీ వ్యవసాయ ప్రశ్న',
      questionPlaceholder:
        'ఉదా: గుంటూరులో నా మిరప ఆకులు ముడుచుకుంటున్నాయి. రాబోయే 3 రోజుల వాతావరణం ప్రకారం నీటిపారుదల ఎలా చేయాలి?',
      cropPhotoLabel: 'పంట ఫోటో (ఐచ్ఛికం)',
      cropPhotoHint:
        'స్పష్టమైన JPEG, PNG లేదా WebP పంట ఫోటోను ఎంచుకోండి లేదా తీయండి (300 KB లోపుకు ఆటోమేటిక్‌గా కంప్రెస్ అవుతుంది).',
      choosePhoto: 'ఫోటో ఎంచుకోండి',
      takePhoto: 'ఫోటో తీయండి',
      capturePhoto: 'ఫోటో క్యాప్చర్ చేయండి',
      cancelCamera: 'కెమెరా రద్దు చేయండి',
      cameraOpening: 'కెమెరా తెరుచుకుంటోంది...',
      cameraLivePreviewAlt: 'లైవ్ పంట కెమెరా ప్రివ్యూ',
      photoCapturedSuccess: 'ఫోటో విజయవంతంగా తీయబడింది.',
      cameraPermissionDeniedError:
        'కెమెరా అనుమతి నిరాకరించబడింది. దయచేసి అనుమతి ఇవ్వండి లేదా "ఫోటో ఎంచుకోండి" ఉపయోగించండి.',
      cameraUnavailableError:
        'ఈ పరికరం లేదా బ్రౌజర్‌లో కెమెరా అందుబాటులో లేదు. దయచేసి "ఫోటో ఎంచుకోండి" ఉపయోగించండి.',
      replacePhoto: 'ఫోటో మార్చండి',
      removePhoto: 'ఫోటో తొలగించండి',
      processingImage: 'ఫోటో సిద్ధం అవుతోంది...',
      imagePreviewAlt: 'ఎంచుకున్న పంట ఫోటో ప్రివ్యూ',
      imageReadyStatus: 'ఫోటో పరిశీలనకు సిద్ధంగా ఉంది',
      imagePrivacyNote:
        'ఫోటో ఈ ప్రశ్న విశ్లేషణకు మాత్రమే ఉపయోగించబడుతుంది మరియు సేవ్ చేయబడదు.',
      imageUnsupportedError:
        'ఈ ఫోటో ఫార్మాట్‌కు మద్దతు లేదు. దయచేసి JPEG, PNG లేదా WebP ఫోటో ఎంచుకోండి.',
      imageTooLargeError:
        'కంప్రెస్ చేసిన తర్వాత కూడా ఈ ఫోటో చాలా పెద్దదిగా ఉంది. దయచేసి చిన్న ఫోటో ఎంచుకోండి.',
      imageReadError: 'ఈ ఫోటోను చదవలేకపోయాము. దయచేసి మరో ఫోటో ప్రయత్నించండి.',
      defaultImageQuestion:
        'దయచేసి ఈ పంట ఫోటోలో కనిపించే లక్షణాలను వివరించి సురక్షితమైన వ్యవసాయ సూచనలు ఇవ్వండి.',
      voiceInputStart: 'మాట్లాడి అడగండి',
      voiceInputStop: 'వినడం ఆపండి',
      voiceListening: 'వింటున్నాము... దయచేసి మీరు ఎంచుకున్న భాషలో స్పష్టంగా మాట్లాడండి.',
      voiceInputUnsupported:
        'ఈ బ్రౌజర్‌లో వాయిస్ ఇన్‌పుట్ సపోర్ట్ లేదు. మీరు మీ ప్రశ్నను టైప్ చేయవచ్చు.',
      voicePermissionDenied:
        'మైక్రోఫోన్ అనుమతి నిరాకరించబడింది. దయచేసి అనుమతి ఇవ్వండి లేదా ప్రశ్నను టైప్ చేయండి.',
      voiceInputError:
        'వాయిస్ సరిగ్గా వినిపించలేదు. దయచేసి మళ్లీ ప్రయత్నించండి లేదా టైప్ చేయండి.',
      listenAdvice: 'సలహా వినండి',
      stopSpeaking: 'ఆడియో ఆపండి',
      speakingAdvice: 'సలహాను చదివి వినిపిస్తోంది...',
      voiceOutputUnsupported: 'ఈ బ్రౌజర్‌లో వాయిస్ ప్లేబ్యాక్ సపోర్ట్ లేదు.',
      selectVoiceLabel: 'వాయిస్ ఎంచుకోండి',
      askAgent: 'ఫార్మ్‌సాథీని అడగండి',
      askingAgent: 'వాతావరణం మరియు వ్యవసాయ సమాచారం పరిశీలిస్తోంది...',
      loadingHelperNote: 'స్థానిక వాతావరణ అంచనాలు మరియు విశ్వసనీయ వ్యవసాయ సమాచారం పరిశీలించబడుతున్నాయి...',
      questionRequired: 'దయచేసి కనీసం 2 అక్షరాల ప్రశ్నను నమోదు చేయండి.',
      agentRequestTimeout: 'అభ్యర్థన సమయం ముగిసింది. దయచేసి కాసేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
      agentRequestFailed: 'ఫార్మ్‌సాథీ బ్యాక్‌ఎండ్‌ను సంప్రదించలేకపోయాము.',
      answerTitle: 'ఫార్మ్‌సాథీ మార్గదర్శకం',
      safetyNotice:
        'సూచన: ఈ సమాచారం మార్గదర్శకం మాత్రమే — ఖచ్చితమైన వ్యాధి నిర్ధారణ లేదా రసాయన మందుల సిఫార్సు కాదు. రసాయన పిచికారీలకు ముందు దగ్గరలోని కృషి విజ్ఞాన కేంద్రం (KVK), రైతు భరోసా కేంద్రం (AP), రైతు వేదిక (తెలంగాణ) లేదా వ్యవసాయ అధికారిని సంప్రదించండి.',
      sampleQuestionsLabel: 'ఉదాహరణ ప్రశ్నలు',
      samplePrompts: [
        {
          label: 'మిరప + వాతావరణం (గుంటూరు)',
          location: 'Guntur, Andhra Pradesh',
          question:
            'గుంటూరులో మిరప ఆకులు ముడుచుకుంటున్నాయి. రాబోయే 3 రోజుల వాతావరణం ప్రకారం నీటిపారుదల మరియు త్రిప్స్/నల్లి పర్యవేక్షణ ఎలా చేయాలి?',
        },
        {
          label: 'వరి నీటి యాజమాన్యం (వరంగల్)',
          location: 'Warangal, Telangana',
          question:
            'వరంగల్ వాతావరణ అంచనా ఆధారంగా వరిలో నీటి యాజమాన్యం మరియు కాండం తొలుచు పురుగు పర్యవేక్షణ పద్ధతులు చెప్పండి.',
        },
        {
          label: 'వేరుశనగ + వర్షం (అనంతపురం)',
          location: 'Anantapur, Andhra Pradesh',
          question:
            'అనంతపురం వాతావరణం తనిఖీ చేసి వేరుశనగ ఊడలు దిగే దశలో నీటి యాజమాన్యం మరియు ఆకుమచ్చ నివారణ సూచనలు ఇవ్వండి.',
        },
      ],
      traceTitle: 'ఏజెంట్ అమలు ట్రేస్ (Execution Trace)',
      traceModel: 'మోడల్',
      traceIterations: 'దశలు (Iterations)',
      tracePlan: 'కార్యాచరణ ప్రణాళిక',
      traceGoal: 'లక్ష్యం',
      traceExpectedTools: 'ప్రణాళిక చేసిన టూల్స్',
      traceToolCalls: 'టూల్ వినియోగ వివరాలు',
      traceNoTools: 'ఈ సమాధానం కోసం బాహ్య టూల్స్ అవసరం లేదు.',
      traceToolInput: 'ధృవీకరించిన ఇన్‌పుట్',
      traceObservation: 'పరిశీలన (Observation)',
      traceError: 'టూల్ లోపం',
      traceErrorsSummary: 'నమోదైన టూల్ లోపాలు',
      traceFinalResponse: 'ట్రేస్‌లో తుది సమాధానం',
      saveAdviceTitle: 'ఈ సలహాను సేవ్ చేయండి',
      saveToHistory: 'నా చరిత్రలో సేవ్ చేయండి',
      savingCase: 'సేవ్ అవుతోంది...',
      consentExplanation:
        'మీ ప్రశ్న, పంట, ప్రాంతం, భాష మరియు ఈ మార్గదర్శకం మీ ప్రైవేట్ వ్యవసాయ చరిత్రలో సేవ్ చేయబడతాయి.',
      consentLabel: 'ఈ వ్యవసాయ సలహాను నా ప్రైవేట్ చరిత్రలో సేవ్ చేయడానికి నేను అంగీకరిస్తున్నాను.',
      savedSuccess: 'మీ చరిత్రలో విజయవంతంగా సేవ్ చేయబడింది.',
      mySavedCases: 'నా సేవ్ చేసిన కేసులు',
      historySubtitle: 'మీరు సేవ్ చేసిన పొలం ప్రశ్నలు మరియు పంట మార్గదర్శకాల వ్యక్తిగత రికార్డు.',
      viewPreviousCases: 'మునుపటి కేసులను చూడండి',
      hidePreviousCases: 'మునుపటి కేసులను దాచండి',
      refreshCases: 'రిఫ్రెష్ చేయండి',
      deleteCase: 'కేసును తొలగించండి',
      deletingCase: 'తొలగిస్తోంది...',
      confirmDeletionTitle: 'తొలగింపును నిర్ధారించండి',
      confirmDeletionMessage: 'తొలగింపును నిర్ధారించండి: సేవ్ చేసిన ఈ కేసు శాశ్వతంగా తొలగించబడుతుంది.',
      confirmDeleteAction: 'అవును, తొలగించండి',
      cancel: 'రద్దు చేయండి',
      loadingCases: 'కేసులు లోడ్ అవుతున్నాయి...',
      noSavedCases: 'ఇంకా సేవ్ చేసిన కేసులు లేవు.',
      authRequired: 'మీ వ్యవసాయ చరిత్రను సేవ్ చేయడానికి లేదా చూడటానికి ప్రామాణీకరణ అవసరం.',
      networkError: 'నెట్‌వర్క్ లోపం. దయచేసి మీ కనెక్షన్ తనిఖీ చేసి మళ్లీ ప్రయత్నించండి.',
      retry: 'మళ్లీ ప్రయత్నించండి',
      caseQuestionLabel: 'ప్రశ్న',
      caseAnswerLabel: 'సేవ్ చేసిన మార్గదర్శకం',
      footerNote: 'ఫార్మ్‌సాథీ · ఆంధ్రప్రదేశ్ మరియు తెలంగాణ చిన్న రైతుల కోసం రూపొందించబడింది.',
      crops: {
        paddy: 'వరి / ధాన్యం',
        cotton: 'పత్తి',
        chilli: 'మిరప',
        groundnut: 'వేరుశనగ',
        maize: 'మొక్కజొన్న',
      },
    },
  },
};

const STORAGE_KEY = 'farmsaathi_language';
const SUPPORTED_LANGUAGES = ['en', 'hi', 'te'];

function getInitialLanguage() {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved && SUPPORTED_LANGUAGES.includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

function syncHtmlLang(lng) {
  if (typeof document !== 'undefined' && SUPPORTED_LANGUAGES.includes(lng)) {
    document.documentElement.lang = lng;
  }
}

const initialLanguage = getInitialLanguage();
syncHtmlLang(initialLanguage);

i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: SUPPORTED_LANGUAGES,
  interpolation: {
    escapeValue: false,
  },
});

i18n.on('languageChanged', (lng) => {
  syncHtmlLang(lng);
  try {
    if (SUPPORTED_LANGUAGES.includes(lng)) {
      window.localStorage.setItem(STORAGE_KEY, lng);
    }
  } catch {
    // Ignore storage access errors
  }
});

export default i18n;
